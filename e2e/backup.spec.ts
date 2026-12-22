import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import pg from 'pg';
import { fillHome } from './home';
import { ownServer } from './own-server';

type Server = Awaited<ReturnType<typeof ownServer>>;

/** The programs of PostgreSQL are in the image of the app; on a computer without them these tests have nothing to run. */
test.skip(
  !/ 18\./.test(spawnSync('pg_dump', ['--version']).stdout?.toString() ?? ''),
  'needs the client of PostgreSQL 18',
);

/** How many rows every table has and what is in them, without what a restore takes away on purpose. */
const everything = async (server: Server) => {
  const tables = await server.sql<{ name: string }>(
    `SELECT relname AS name FROM pg_class WHERE relkind = 'r' AND relnamespace = 'public'::regnamespace
       AND relname NOT IN ('sessions', 'access_links') ORDER BY 1`,
  );
  const all: Record<string, unknown> = {};
  for (const { name } of tables)
    [all[name]] = await server.sql(
      `SELECT count(*)::int AS rows, md5(string_agg(t::text, '|' ORDER BY t::text)) AS content FROM ${name} t`,
    );
  return all;
};

test('a copy brings everything back, and sessions from before it do not', async ({ page, playwright }) => {
  test.setTimeout(120_000);
  const server = await ownServer('backup', { CHAT_PROVIDER: 'fake' });
  const context = await page.context().browser()!.newContext({ baseURL: server.baseURL });
  const home = await context.newPage();
  try {
    await fillHome(home);
    expect(
      (await server.openfiorino('link', (await (await home.request.get('/api/auth/me')).json()).email)).code,
    ).toBe(0);
    // Quiet work of the first minutes, such as badges, would change rows between the copy and the look at them.
    await server.halt();
    const before = await everything(server);
    expect(Object.values(before).filter((t) => (t as { rows: number }).rows > 0).length).toBeGreaterThan(30);
    const copy = await server.command(['backup']);
    expect(copy).toMatchObject({ code: 0, err: 'The copy is complete.\n' });
    expect(copy.out.subarray(0, 5).toString()).toBe('PGDMP');

    await server.sql(`UPDATE users SET name = 'Zmieniona'`);
    await server.sql('DELETE FROM bank_tx');
    await server.sql('CREATE TABLE made_later (id int)');

    // Without a yes it says what would go.
    const asked = await server.command(['restore'], copy.out);
    expect(asked).toMatchObject({
      code: 2,
      err: expect.stringMatching(/accounts: 1, homes: 1\. Nothing was changed/),
    });
    const changed = await everything(server);

    // Files that are no copy change nothing.
    for (const [name, file] of [
      ['cut in half', copy.out.subarray(0, copy.out.length / 2)],
      ['cut near the end', copy.out.subarray(0, copy.out.length - 200)],
      ['random', randomBytes(20_000)],
      ['empty', Buffer.alloc(0)],
    ] as const) {
      const refused = await server.command(['restore', '--yes'], file);
      expect(refused.code, name).toBe(1);
      expect(refused.err, name).toContain('The database is as it was.');
      expect(refused.err, name).not.toMatch(/NOTICE|cascades/);
      expect(refused.out.toString(), name).toBe('');
      expect(await everything(server), name).toEqual(changed);
    }

    const done = await server.command(['restore', '--yes'], copy.out);
    expect(done.err).toBe(
      'Start the app: docker compose start app. An older copy is brought up to date at the start.\n',
    );
    expect(done).toMatchObject({ code: 0 });
    expect(done.out.toString()).toMatch(
      /^Restored: accounts: 1, homes: 1\. Before: accounts: 1, homes: 1\.$/m,
    );
    expect(await everything(server)).toEqual(before);
    expect(await server.sql('SELECT 1 FROM sessions')).toEqual([]);
    expect(await server.sql('SELECT 1 FROM access_links')).toEqual([]);

    await server.resume();
    expect((await home.request.get('/api/auth/me')).status()).toBe(401);
    const r = await playwright.request.newContext({ baseURL: server.baseURL });
    const [{ email }] = await server.sql<{ email: string }>('SELECT email FROM users ORDER BY id LIMIT 1');
    expect((await r.post('/api/auth/login', { data: { email, password: 'correct-horse' } })).ok()).toBe(true);

    // While the app runs a copy may be made, and nothing may be restored.
    expect((await server.command(['backup'])).code).toBe(0);
    expect(await server.command(['restore', '--yes'], copy.out)).toMatchObject({
      code: 1,
      err: expect.stringContaining('Stop the app first'),
    });
    expect((await r.get('/api/auth/me')).ok()).toBe(true);

    // A copy from a newer app is refused.
    await server.sql(`INSERT INTO migrations (name) VALUES ('209901010000_later.sql')`);
    const newer = await server.command(['backup']);
    await server.sql(`DELETE FROM migrations WHERE name LIKE '2099%'`);
    await server.halt();
    const refused = await server.command(['restore', '--yes'], newer.out);
    expect(refused).toMatchObject({ code: 1, err: expect.stringContaining('newer version of the app') });
    expect(await server.sql(`SELECT 1 FROM migrations WHERE name LIKE '2099%'`)).toEqual([]);

    // An older app does not touch such a database, and a copy from before the update is the way back.
    await server.sql(`INSERT INTO migrations (name) VALUES ('209901010000_later.sql')`);
    await server.sql(`DELETE FROM migrations WHERE name = '202612251700_confirmed_sessions.sql'`);
    const start = await server.refused();
    expect(start.code).toBe(1);
    expect(start.said).toContain(
      'The database is from a newer version of the app (it has 209901010000_later.sql)',
    );
    expect(start.said).not.toContain('    at ');
    expect(await server.sql(`SELECT 1 FROM migrations WHERE name LIKE '202612251700%'`)).toEqual([]);
    expect((await server.command(['restore', '--yes'], copy.out)).code).toBe(0);
    await server.resume();
  } finally {
    await context.close();
    await server.stop();
  }
});

test('a copy of an earlier version is brought up to date at the next start', async ({ playwright }) => {
  const DIR = 'apps/api/migrations';
  const files = readdirSync(DIR)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const old = files.slice(0, files.indexOf('202612251400_new_envelopes.sql'));
  const earlier = async (db: pg.Client) => {
    await db.query('CREATE TABLE migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())');
    for (const f of old) {
      await db.query(readFileSync(`${DIR}/${f}`, 'utf8'));
      await db.query('INSERT INTO migrations (name) VALUES ($1)', [f]);
    }
    await db.query(`INSERT INTO households (name) VALUES ('Dawny dom')`);
  };
  // The copy is made before the app of today sees that database.
  let copy = Buffer.alloc(0);
  const source = await ownServer('old', {}, async (db) => {
    await earlier(db);
    const { database, user, password, host, port } = db;
    copy = spawnSync('pg_dump', ['--format=custom', '--no-owner'], {
      env: {
        ...process.env,
        PGHOST: host,
        PGPORT: String(port),
        PGUSER: user,
        PGPASSWORD: String(password),
        PGDATABASE: database,
      },
      maxBuffer: 1e9,
    }).stdout;
  });
  const server = await ownServer('older');
  try {
    await source.stop();
    await server.halt();
    const done = await server.command(['restore', '--yes'], copy);
    expect(done.code, done.err).toBe(0);
    expect(await server.sql('SELECT 1 FROM migrations')).toHaveLength(old.length);
    expect((await server.openfiorino('accounts')).err).toContain('older version');
    await server.resume();
    expect(await server.sql('SELECT 1 FROM migrations')).toHaveLength(files.length);
    expect(await server.sql('SELECT name FROM households')).toEqual([{ name: 'Dawny dom' }]);
    const r = await playwright.request.newContext({ baseURL: server.baseURL });
    expect((await r.get('/api/auth/signup')).ok()).toBe(true);
  } finally {
    await server.stop();
  }
});

test('neither command writes to a terminal, and the password of the database is told to nobody', async () => {
  const server = await ownServer('terminal');
  try {
    // `script` gives the command a terminal of its own.
    const typed = (line: string) =>
      spawnSync('script', ['-qec', `node apps/api/dist/cli/main.js ${line}`, '/dev/null'], {
        env: { ...process.env, DATABASE_URL: 'postgres://openfiorino:very-secret@127.0.0.1:1/openfiorino' },
      });
    const refused = typed('backup');
    expect(refused.status).toBe(2);
    expect(refused.stdout.toString()).toContain('Send it to a file: openfiorino backup > openfiorino.dump');
    const failed = spawnSync('node', ['apps/api/dist/cli/main.js', 'backup'], {
      env: { ...process.env, DATABASE_URL: 'postgres://openfiorino:very-secret@127.0.0.1:1/openfiorino' },
    });
    expect(failed.status).toBe(1);
    expect(failed.stdout.toString() + failed.stderr.toString()).not.toContain('very-secret');
  } finally {
    await server.stop();
  }
});

test('a copy goes into an empty database of another name and owner, as when moving an installation', async ({
  page,
}) => {
  test.setTimeout(120_000);
  const server = await ownServer('moved_from', { CHAT_PROVIDER: 'fake' });
  const context = await page.context().browser()!.newContext({ baseURL: server.baseURL });
  const base = new URL(
    process.env['E2E_DATABASE_URL'] ?? 'postgres://openfiorino:openfiorino@127.0.0.1:5442/openfiorino_e2e',
  );
  const name = `${base.pathname.slice(1).replace(/_e2e$/, '')}_moved_to_e2e`;
  const owner = `${name}_owner`;
  const admin = async (query: string) => {
    const db = new pg.Client({ connectionString: new URL('/postgres', base).href });
    await db.connect();
    try {
      await db.query(query);
    } finally {
      await db.end();
    }
  };
  const gone = async () => {
    await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    await admin(`DROP ROLE IF EXISTS ${owner}`);
  };
  try {
    await fillHome(await context.newPage());
    await server.halt();
    const homes = `SELECT (SELECT count(*)::int FROM users) AS accounts,
      (SELECT md5(string_agg(email || name, '|' ORDER BY id)) FROM users) AS people,
      (SELECT md5(string_agg(name, '|' ORDER BY id)) FROM households) AS homes`;
    const [before] = await server.sql(homes);
    const copy = await server.command(['backup']);
    expect(copy.code).toBe(0);

    await gone();
    await admin(`CREATE ROLE ${owner} LOGIN PASSWORD 'moved'`);
    await admin(`CREATE DATABASE ${name} OWNER ${owner}`);
    const url = new URL(`/${name}`, base);
    url.username = owner;
    url.password = 'moved';
    const restored = spawnSync('node', ['apps/api/dist/cli/main.js', 'restore', '--yes'], {
      env: { ...process.env, DATABASE_URL: url.href },
      input: copy.out,
    });
    expect(restored.status, restored.stderr.toString()).toBe(0);
    expect(restored.stdout.toString()).toMatch(
      /^Restored: accounts: 1, homes: 1\. Before: accounts: 0, homes: 0\.$/m,
    );
    const db = new pg.Client({ connectionString: url.href });
    await db.connect();
    try {
      expect((await db.query(homes)).rows[0]).toEqual(before);
      const [{ tables }] = (
        await db.query(
          `SELECT count(*)::int AS tables FROM pg_tables WHERE schemaname = 'public' AND tableowner <> $1`,
          [owner],
        )
      ).rows;
      expect(tables).toBe(0);
    } finally {
      await db.end();
    }
  } finally {
    await context.close();
    await server.stop();
    await gone();
  }
});
