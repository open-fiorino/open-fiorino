import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import pg from 'pg';
import { ownServer } from './own-server';

type Server = Awaited<ReturnType<typeof ownServer>>;

test.skip(
  !/ 18\./.test(spawnSync('pg_dump', ['--version']).stdout?.toString() ?? ''),
  'needs the client of PostgreSQL 18',
);
// Each test starts servers of its own; one at a time keeps the shared database under its limit of connections.
test.describe.configure({ mode: 'default' });

const MIGRATIONS = 'apps/api/migrations';
const ALL = readdirSync(MIGRATIONS)
  .filter((f) => f.endsWith('.sql'))
  .sort();
const OLD = ALL.slice(0, ALL.indexOf('202612251400_new_envelopes.sql'));

/** A database as an earlier version left it: the first start makes a copy of it by name. */
const earlier = async (db: pg.Client) => {
  await db.query('CREATE TABLE migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())');
  for (const f of OLD) {
    await db.query(readFileSync(`${MIGRATIONS}/${f}`, 'utf8'));
    await db.query('INSERT INTO migrations (name) VALUES ($1)', [f]);
  }
  await db.query(`INSERT INTO households (name) VALUES ('Dawny dom')`);
};

const dirs: string[] = [];
const folder = () => {
  const dir = mkdtempSync(join(tmpdir(), 'openfiorino-copies-'));
  dirs.push(dir);
  return dir;
};
test.afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});
const named = (dir: string) => readdirSync(dir).find((f) => f.includes('-update-'))!;

const data = async (server: Server) => ({
  homes: await server.sql(`SELECT name FROM households ORDER BY id`),
  migrations: (await server.sql('SELECT 1 FROM migrations')).length,
});

/** Connections of the app other than the one holding its lock, which an app before the lock did not have. */
const working = async (server: Server) =>
  (
    await server.sql<{ n: number }>(
      `SELECT count(*)::int AS n FROM pg_stat_activity WHERE datname = current_database()
         AND backend_type = 'client backend' AND pid <> pg_backend_pid()
         AND application_name <> 'openfiorino running'`,
    )
  )[0]!.n;

/** Holders of the lock of the running app, seen from another database so the look itself connects to nothing. */
const held = async (server: Server, mode: 'ShareLock' | 'ExclusiveLock') => {
  const url = new URL(server.databaseUrl);
  const db = new pg.Client({ connectionString: new URL('/postgres', url).href });
  await db.connect();
  try {
    const { rows } = await db.query(
      `SELECT count(*)::int AS n FROM pg_locks WHERE locktype = 'advisory' AND objid = 4401 AND mode = $1
         AND granted AND database = (SELECT oid FROM pg_database WHERE datname = $2)`,
      [mode, url.pathname.slice(1)],
    );
    return (rows[0] as { n: number }).n;
  } finally {
    await db.end();
  }
};

const refusedWhileRunning = { code: 1, err: expect.stringContaining('Stop the app first') };

test('a restore is refused while the app runs, however long idle, and works once it is stopped or killed', async ({
  playwright,
}) => {
  test.setTimeout(180_000);
  const dir = folder();
  const server = await ownServer('restore_idle', { BACKUP_DIR: dir }, earlier);
  try {
    const r = await playwright.request.newContext({ baseURL: server.baseURL });
    expect((await r.get('/api/auth/signup')).ok()).toBe(true);
    const copy = await server.command(['backup']);
    expect(copy.code).toBe(0);
    await server.sql(`INSERT INTO households (name) VALUES ('Później')`);
    const before = await data(server);

    // The app closes connections idle for 10 s; before the lock a restore then went through.
    await expect.poll(() => working(server), { timeout: 60_000, intervals: [1_000] }).toBe(0);
    const stdin = await server.command(['restore', '--yes'], copy.out);
    expect(stdin).toMatchObject(refusedWhileRunning);
    expect(stdin.out.toString()).toBe('');
    expect(await server.openfiorino('restore', named(dir), '--yes')).toMatchObject(refusedWhileRunning);
    expect(await data(server)).toEqual(before);

    // Other commands work beside it, and a second app on the same data starts.
    for (const args of [['accounts'], ['backups'], ['migrate']])
      expect((await server.openfiorino(...args)).code, args[0]).toBe(0);
    expect((await server.command(['backup'])).code).toBe(0);
    const second = await server.another();
    try {
      await expect.poll(() => held(server, 'ShareLock')).toBe(2);
      expect(await server.command(['restore', '--yes'], copy.out)).toMatchObject(refusedWhileRunning);
    } finally {
      second.kill('SIGKILL');
    }

    // Connections cut by the database, as at its restart: the app takes the lock again by itself.
    await server.sql(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity
         WHERE datname = current_database() AND pid <> pg_backend_pid()`,
    );
    await expect.poll(() => held(server, 'ShareLock'), { timeout: 5_000 }).toBe(1);
    expect(await server.command(['restore', '--yes'], copy.out)).toMatchObject(refusedWhileRunning);
    expect(server.lines.join('\n')).toContain('the lock of the running app is held again');
    expect((await r.get('/api/auth/signup')).ok()).toBe(true);
    expect(await data(server)).toEqual(before);

    await server.halt();
    const stopped = await server.command(['restore', '--yes'], copy.out);
    expect(stopped.code, stopped.err).toBe(0);
    expect((await data(server)).homes).toEqual([{ name: 'Dawny dom' }]);

    await server.resume();
    await server.sql(`INSERT INTO households (name) VALUES ('Po starcie')`);
    await server.halt('SIGKILL');
    const killed = await server.command(['restore', '--yes'], copy.out);
    expect(killed.code, killed.err).toBe(0);
    expect((await data(server)).homes).toEqual([{ name: 'Dawny dom' }]);
  } finally {
    await server.stop();
  }
});

test('during a restore a second one is refused and the app does not start; afterwards it starts on the copy', async () => {
  test.setTimeout(120_000);
  const dir = folder();
  const server = await ownServer('restore_during', { BACKUP_DIR: dir }, earlier);
  try {
    const older = readFileSync(join(dir, named(dir)));
    await server.sql(`INSERT INTO households (name) VALUES ('Później')`);
    await server.halt();
    const copies = readdirSync(dir).sort();

    // A restore waiting for its file holds the lock the whole time.
    const first = spawn('node', ['apps/api/dist/cli/main.js', 'restore', '--yes'], {
      env: { ...process.env, DATABASE_URL: server.databaseUrl },
    });
    first.stdin.on('error', () => undefined);
    let said = '';
    first.stderr.on('data', (chunk: Buffer) => (said += chunk.toString()));
    const ended = new Promise<number | null>((done) => first.on('close', done));
    await expect.poll(() => held(server, 'ExclusiveLock'), { timeout: 10_000 }).toBe(1);

    expect(await server.command(['restore', '--yes'], older)).toMatchObject({
      code: 1,
      err: expect.stringContaining('Another restore is running'),
    });
    const start = await server.refused();
    expect(start.code).toBe(1);
    expect(start.said).toContain('A restore of a copy is running, so the app did not start');
    expect(start.said).not.toContain('    at ');

    first.stdin.end(older);
    expect(await ended, said).toBe(0);
    expect(readdirSync(dir).sort()).toEqual(copies);
    expect(await data(server)).toEqual({ homes: [{ name: 'Dawny dom' }], migrations: OLD.length });

    await server.resume();
    expect(await data(server)).toEqual({ homes: [{ name: 'Dawny dom' }], migrations: ALL.length });
  } finally {
    await server.stop();
  }
});
