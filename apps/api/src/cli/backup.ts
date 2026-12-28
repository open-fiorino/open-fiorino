import { type ChildProcess, spawn } from 'node:child_process';
import { once } from 'node:events';
import { pipeline } from 'node:stream/promises';
import pg from 'pg';
import { connection } from '../db/connection.js';
import { databaseUrl } from '../db/db.service.js';
import { keptOf } from '../backups/copies.js';
import { Place } from '../backups/place.js';
import { migrateWithCopy } from '../backups/update.js';
import { known } from '../db/migrate.js';
import { RUNNING_LOCK } from '../db/running.js';
import { CliError, type Command, type Io, YES } from './command.js';
import { table } from './table.js';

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
async function state(db: pg.Client): Promise<{ accounts: number; homes: number; busy: boolean }> {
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
}

/** Takes the lock of the running app alone, for as long as `db` stays open; says why when it cannot. */
async function lockOut(db: pg.Client): Promise<void> {
  const { rows } = await db.query(
    `SELECT pg_try_advisory_lock($1) AS got,
            EXISTS (SELECT 1 FROM pg_locks WHERE locktype = 'advisory' AND granted AND mode = 'ExclusiveLock'
                      AND database = (SELECT oid FROM pg_database WHERE datname = current_database())
                      AND classid = 0 AND objid = $1 AND objsubid = 1) AS restoring`,
    [RUNNING_LOCK],
  );
  const { got, restoring } = rows[0] as { got: boolean; restoring: boolean };
  if (got) return;
  if (restoring) throw new CliError('Another restore is running. Nothing was changed.');
  throw new CliError('The app is running. Nothing was changed. Stop the app first: docker compose stop app');
}

const told = (s: { accounts: number; homes: number }) => `accounts: ${s.accounts}, homes: ${s.homes}`;
const quoted = (names: string[]) => names.map((n) => `'${n.replaceAll("'", "''")}'`).join(', ');

/** The place of the copies the app makes, or a sentence on why there is none. */
async function place(): Promise<Place> {
  const found = await Place.open();
  if (found instanceof Place) return found;
  throw new CliError(`There are no copies made by the app: ${found.none}.`);
}

/** A file in the place of copies, by its name alone. */
async function copyNamed(name: string): Promise<string> {
  const p = await place();
  if (!(await p.list()).some((c) => c.name === name))
    throw new CliError(`There is no copy named ${name}. They are listed by: openfiorino backups`, 2);
  return p.path(name);
}

const size = (bytes: number) =>
  bytes < 1024 * 1024 ? `${Math.ceil(bytes / 1024)} kB` : `${(bytes / 1024 / 1024).toFixed(1)} MB`;

export const backups: Command = {
  name: 'backups',
  summary: 'Lists the copies the app makes every day and before an update.',
  options: { json: { type: 'boolean' } },
  help: [
    'They are in BACKUP_DIR, in the image the volume "backups". Restore one by its name:',
    'docker compose run --rm app openfiorino restore <name> --yes',
  ],
  alone: async ({ options }, io) => {
    const copies = await (await place()).list();
    const rows = copies.map((c) => ({
      name: c.name,
      made: c.at.toISOString(),
      size: c.size,
      version: c.version,
      reason: c.reason === 'daily' ? 'daily' : 'before update',
    }));
    if (options['json']) return io.out(JSON.stringify(rows));
    if (!rows.length) return io.out('No copies yet.');
    io.out(
      table(
        ['MADE', 'SIZE', 'VERSION', 'REASON', 'NAME'],
        rows.map((r) => [r.made.slice(0, 16).replace('T', ' '), size(r.size), r.version, r.reason, r.name]),
      ),
    );
  },
};

export const migrateCommand: Command = {
  name: 'migrate',
  summary: 'Brings the database up to date, as the start of the app does.',
  options: { 'without-copy': { type: 'boolean' } },
  help: [
    'The start makes a copy first; when that copy fails it changes nothing and does not start.',
    'To update once without the copy: docker compose run --rm app openfiorino migrate --without-copy',
  ],
  alone: async ({ options }, io) => {
    const found = options['without-copy'] === true ? null : await Place.open();
    const applied = await migrateWithCopy(
      found instanceof Place ? found : null,
      keptOf(process.env['BACKUPS_KEPT']),
      { log: io.err, error: io.err },
    );
    io.out(applied.length ? `Applied: ${applied.join(', ')}` : 'The database was up to date.');
  },
};

export const restore: Command = {
  name: 'restore',
  summary: 'Replaces everything in the database with a copy from standard input, or one the app made.',
  mayTake: ['copy'],
  options: YES,
  help: [
    'Stop the app first: docker compose stop app',
    'Then: docker compose run --rm -T app openfiorino restore --yes < openfiorino.dump',
    'or, with a name from openfiorino backups: docker compose run --rm app openfiorino restore <name> --yes',
    'All or nothing: a wrong or cut file changes nothing. Everyone has to sign in again afterwards, and one-time links',
    'end; MCP tokens of the copy work again. Without --yes it only says what would be lost.',
  ],
  alone: async ({ values, options }, io) => {
    const named = values['copy'] ? await copyNamed(values['copy']) : null;
    if (!named && process.stdin.isTTY)
      throw new CliError('Give the copy: openfiorino restore --yes < openfiorino.dump', 2);
    const db = new pg.Client({ connectionString: databaseUrl() });
    await db.connect();
    try {
      await replace(db, named, options['yes'] === true, io);
    } finally {
      await db.end();
    }
  },
};

async function replace(db: pg.Client, named: string | null, yes: boolean, io: Io): Promise<void> {
  // First: during another restore its open transaction would hold up the look at the data.
  if (yes) await lockOut(db);
  const now = await state(db);
  const lost = told(now);
  if (!yes)
    throw new CliError(
      `This would replace everything in the database: ${lost}. Nothing was changed; add --yes to do it.`,
      2,
    );
  if (now.busy)
    throw new CliError('Something is connected to the database. Stop the app first: docker compose stop app');

  // One transaction from the old data to the new. Without the last line everything stays as it was.
  const read = start(
    'pg_restore',
    ['--file=-', '--no-owner', '--no-acl', ...(named ? [named] : [])],
    [named ? 'ignore' : 'inherit', 'pipe'],
  );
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
  const after = await state(db);
  io.out(`Restored: ${told(after)}. Before: ${lost}.`);
  io.err('Start the app: docker compose start app. An older copy is brought up to date at the start.');
}
