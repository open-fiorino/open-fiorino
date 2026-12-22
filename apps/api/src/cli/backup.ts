import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { pipeline } from 'node:stream/promises';
import pg from 'pg';
import { databaseUrl } from '../db/db.service.js';
import { known } from '../db/migrate.js';
import { CliError, type Command, YES } from './command.js';

/** How the programs of PostgreSQL find the database: in their environment, as arguments are open to every process. */
export function connection(url = databaseUrl()): Record<string, string> {
  const u = new URL(url);
  const env = {
    PGHOST: decodeURIComponent(u.hostname),
    PGPORT: u.port,
    PGUSER: decodeURIComponent(u.username),
    PGPASSWORD: decodeURIComponent(u.password),
    PGDATABASE: decodeURIComponent(u.pathname.slice(1)),
    PGSSLMODE: u.searchParams.get('sslmode') ?? '',
  };
  return Object.fromEntries(Object.entries(env).filter(([, v]) => v));
}

type Stdio = 'ignore' | 'inherit' | 'pipe';
function start(program: string, args: string[], stdio: [Stdio, Stdio]): ChildProcess {
  return spawn(program, args, { env: { ...process.env, ...connection() }, stdio: [...stdio, 'inherit'] });
}

/** Resolves when the program ends well. */
async function ended(program: string, child: ChildProcess): Promise<void> {
  const [code] = (await once(child, 'close').catch((e: NodeJS.ErrnoException) => {
    throw e.code === 'ENOENT'
      ? new CliError(
          `${program} was not found. The image of the app has it; elsewhere install the client of PostgreSQL 18.`,
        )
      : e;
  })) as [number | null];
  if (code !== 0) throw new CliError(`${program} did not end well (code ${code ?? 'none'}).`);
}

export const backup: Command = {
  name: 'backup',
  summary: 'Writes a copy of the whole database to standard output.',
  help: [
    'Send it to a file: openfiorino backup > openfiorino.dump',
    'It works while the app runs. The copy holds everything and is not encrypted; OPENFIORINO_SECRET_KEY is not in it.',
  ],
  alone: async (_, io) => {
    if (process.stdout.isTTY)
      throw new CliError(
        'The copy is not for reading. Send it to a file: openfiorino backup > openfiorino.dump',
        2,
      );
    // Straight from pg_dump to the output, so the size of the copy does not matter.
    const dump = start('pg_dump', ['--format=custom', '--no-owner', '--no-acl'], ['ignore', 'inherit']);
    await ended('pg_dump', dump);
    io.err('The copy is complete.');
  },
};

/** What there is now, and whether anything else uses the database. */
async function state(): Promise<{ accounts: number; homes: number; busy: boolean }> {
  const db = new pg.Client({ connectionString: databaseUrl() });
  await db.connect();
  try {
    const { rows } = await db.query(
      `SELECT to_regclass('public.users') IS NOT NULL AS made,
              EXISTS (SELECT 1 FROM pg_stat_activity WHERE datname = current_database()
                        AND backend_type = 'client backend' AND pid <> pg_backend_pid()) AS busy`,
    );
    const { made, busy } = rows[0] as { made: boolean; busy: boolean };
    if (!made) return { accounts: 0, homes: 0, busy };
    const count = await db.query(
      'SELECT (SELECT count(*)::int FROM users) AS accounts, (SELECT count(*)::int FROM households) AS homes',
    );
    return { ...(count.rows[0] as { accounts: number; homes: number }), busy };
  } finally {
    await db.end();
  }
}

const told = (s: { accounts: number; homes: number }) => `accounts: ${s.accounts}, homes: ${s.homes}`;
const quoted = (names: string[]) => names.map((n) => `'${n.replaceAll("'", "''")}'`).join(', ');

export const restore: Command = {
  name: 'restore',
  summary: 'Replaces everything in the database with a copy from standard input.',
  options: YES,
  help: [
    'Stop the app first: docker compose stop app',
    'Then: docker compose run --rm -T app openfiorino restore --yes < openfiorino.dump',
    'All or nothing: a wrong or cut file changes nothing. Everyone has to sign in again afterwards, and one-time links',
    'end; MCP tokens of the copy work again. Without --yes it only says what would be lost.',
  ],
  alone: async ({ options }, io) => {
    if (process.stdin.isTTY)
      throw new CliError('Give the copy: openfiorino restore --yes < openfiorino.dump', 2);
    const now = await state();
    const lost = told(now);
    if (options['yes'] !== true)
      throw new CliError(
        `This would replace everything in the database: ${lost}. Nothing was changed; add --yes to do it.`,
        2,
      );
    if (now.busy)
      throw new CliError(
        'Something is connected to the database. Stop the app first: docker compose stop app',
      );

    // One transaction from the old data to the new. Without the last line everything stays as it was.
    const read = start('pg_restore', ['--file=-', '--no-owner', '--no-acl'], ['inherit', 'pipe']);
    const write = start(
      'psql',
      ['--no-psqlrc', '--quiet', '--set=ON_ERROR_STOP=1', '--output=/dev/null'],
      ['pipe', 'ignore'],
    );
    const sql = write.stdin!;
    // It closes early when the copy is refused; the code at its end says so.
    sql.on('error', () => undefined);
    const reading = ended('pg_restore', read);
    const writing = ended('psql', write);
    // Both are awaited below; until then a failure of one must not end the process.
    reading.catch(() => undefined);
    writing.catch(() => undefined);
    try {
      // Without the first line the database names every table it drops.
      sql.write(
        'SET client_min_messages = warning;\nBEGIN;\nDROP SCHEMA public CASCADE;\nCREATE SCHEMA public;\n',
      );
      await Promise.race([pipeline(read.stdout!, sql, { end: false }), writing]);
      await reading;
      sql.end(
        `DO $$ BEGIN
           IF EXISTS (SELECT 1 FROM public.migrations WHERE name NOT IN (${quoted(await known())})) THEN
             RAISE EXCEPTION 'The copy is from a newer version of the app. Update the app first.';
           END IF;
         END $$;
         DELETE FROM public.sessions;
         DO $$ BEGIN
           IF to_regclass('public.access_links') IS NOT NULL THEN DELETE FROM public.access_links; END IF;
         END $$;
         COMMIT;\n`,
      );
      await writing;
    } catch (e) {
      read.kill();
      sql.end();
      await writing.catch(() => undefined);
      io.err(e instanceof Error ? e.message : String(e));
      throw new CliError('The copy was not restored. The database is as it was.');
    }
    const after = await state();
    io.out(`Restored: ${told(after)}. Before: ${lost}.`);
    io.err('Start the app: docker compose start app. An older copy is brought up to date at the start.');
  },
};
