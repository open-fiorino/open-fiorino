import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import type pg from 'pg';
import { ownServer } from './own-server';

test.skip(
  !/ 18\./.test(spawnSync('pg_dump', ['--version']).stdout?.toString() ?? ''),
  'needs the client of PostgreSQL 18',
);
// Each test starts a server of its own; one at a time keeps the shared database under its limit of connections.
test.describe.configure({ mode: 'default' });

const MIGRATIONS = 'apps/api/migrations';
const ALL = readdirSync(MIGRATIONS)
  .filter((f) => f.endsWith('.sql'))
  .sort();
const OLD = ALL.slice(0, ALL.indexOf('202612251400_new_envelopes.sql'));

/** A database as an earlier version of the app left it, with one home in it. */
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
  for (const d of dirs) {
    chmodSync(d, 0o700);
    rmSync(d, { recursive: true, force: true });
  }
});

/** A pg_dump that writes half a copy and fails as on a full disk. */
const failing = () => {
  const bin = folder();
  writeFileSync(
    join(bin, 'pg_dump'),
    `#!/bin/sh\necho half-a-copy\necho 'pg_dump: error: could not write to output file: No space left on device' >&2\nexit 1\n`,
  );
  chmodSync(join(bin, 'pg_dump'), 0o755);
  return `${bin}:${process.env['PATH']}`;
};

const files = (dir: string) => readdirSync(dir).sort();
const daily = (dir: string) =>
  expect.poll(() => files(dir).filter((f) => f.includes('-daily-') && !f.endsWith('.part')), {
    timeout: 20_000,
  });

test('a start on an earlier database leaves a copy, and restoring it by name gives the data from before', async () => {
  test.setTimeout(120_000);
  const dir = folder();
  const server = await ownServer('copy_old', { BACKUP_DIR: dir }, earlier);
  try {
    expect(server.lines.join('\n')).toMatch(/a copy before the update: openfiorino-.+-update-v[\d.]+\.dump/);
    await daily(dir).toHaveLength(1);
    const [before] = files(dir).filter((f) => f.includes('-update-'));
    expect(before).toBeDefined();
    for (const f of files(dir)) expect(statSync(join(dir, f)).mode & 0o777).toBe(0o600);
    expect(statSync(dir).mode & 0o777).toBe(0o700);
    expect(await server.sql('SELECT 1 FROM migrations')).toHaveLength(ALL.length);
    await server.sql(`INSERT INTO households (name) VALUES ('Później')`);

    const list = await server.openfiorino('backups');
    expect(list.code).toBe(0);
    expect(list.out).toMatch(/^MADE +SIZE +VERSION +REASON +NAME$/m);
    expect(list.out).toMatch(/ kB +\d+\.\d+\.\d+ +before update +openfiorino-/);
    expect(list.out).toMatch(/ daily +openfiorino-/);

    await server.halt();
    // The same questions and refusals as with a file on the input.
    expect(await server.openfiorino('restore', before!)).toMatchObject({
      code: 2,
      err: expect.stringMatching(/accounts: 0, homes: 2\. Nothing was changed/),
    });
    expect(await server.openfiorino('restore', 'openfiorino-nope.dump', '--yes')).toMatchObject({
      code: 2,
      err: expect.stringContaining('openfiorino backups'),
    });
    const done = await server.openfiorino('restore', before!, '--yes');
    expect(done.code, done.err).toBe(0);
    expect(await server.sql('SELECT 1 FROM migrations')).toHaveLength(OLD.length);
    expect(await server.sql('SELECT name FROM households')).toEqual([{ name: 'Dawny dom' }]);
  } finally {
    await server.stop();
  }
});

test('a failing copy before migrations changes nothing and stops the app; once without it works', async () => {
  test.setTimeout(90_000);
  const dir = folder();
  const server = await ownServer('copy_fail', { BACKUP_DIR: dir, PATH: failing() }, earlier, false);
  try {
    const start = await server.refused();
    expect(start.code).toBe(1);
    expect(start.said).toContain(
      'the copy before the update failed: pg_dump: error: could not write to output file: No space left on device',
    );
    expect(start.said).toContain(
      'Nothing was changed, as the copy before the update failed. Make room for it, or update once without it: docker compose run --rm app openfiorino migrate --without-copy',
    );
    expect(start.said).not.toContain('    at ');
    expect(await server.sql('SELECT 1 FROM migrations')).toHaveLength(OLD.length);
    expect(files(dir)).toEqual([]);

    const once = await server.openfiorino('migrate', '--without-copy');
    expect(once.code, once.err).toBe(0);
    expect(once.out).toContain('Applied: 202612251400_new_envelopes.sql');
    await server.resume({ PATH: process.env['PATH']! });
    await daily(dir).toHaveLength(1);
    expect(files(dir).filter((f) => f.includes('-update-'))).toEqual([]);
    expect(await server.sql('SELECT name FROM households')).toEqual([{ name: 'Dawny dom' }]);
  } finally {
    await server.stop();
  }
});

test('a failing daily copy leaves earlier files and a working app, and no unfinished file after the next start', async () => {
  test.setTimeout(90_000);
  const dir = folder();
  const old = 'openfiorino-2026-12-20T030000Z-daily-v0.1.0.dump';
  const update = 'openfiorino-2026-12-19T120000Z-update-v0.1.0.dump';
  writeFileSync(join(dir, old), 'an earlier copy', { mode: 0o600 });
  writeFileSync(join(dir, update), 'a copy before an update', { mode: 0o600 });
  const server = await ownServer('copy_daily', { BACKUP_DIR: dir, PATH: failing() });
  try {
    await expect
      .poll(() => server.lines.join('\n'), { timeout: 20_000 })
      .toContain(
        'the daily copy of the database failed, next try in an hour: pg_dump: error: could not write to output file: No space left on device',
      );
    expect(files(dir)).toEqual([update, old]);
    expect(readFileSync(join(dir, old), 'utf8')).toBe('an earlier copy');
    expect((await fetch(`${server.baseURL}/api/health`)).ok).toBe(true);

    await server.halt();
    // As a stop in the middle of a copy leaves it.
    const cut = `.openfiorino-2026-12-27T030000Z-daily-v0.1.0.dump.part`;
    writeFileSync(join(dir, cut), 'half', { mode: 0o600 });
    await server.resume({ PATH: process.env['PATH']! });
    await daily(dir).toHaveLength(2);
    expect(files(dir)).not.toContain(cut);
    expect(files(dir).filter((f) => f.endsWith('.part'))).toEqual([]);
    expect(files(dir)).toContain(update);
  } finally {
    await server.stop();
  }
});

test('a new, empty database starts without a copy before migrations', async () => {
  const dir = folder();
  const server = await ownServer('copy_new', { BACKUP_DIR: dir });
  try {
    await daily(dir).toHaveLength(1);
    expect(files(dir)).toHaveLength(1);
    expect(server.lines.join('\n')).not.toContain('a copy before the update');
  } finally {
    await server.stop();
  }
});

test('without a place for copies the app starts and logs one line', async () => {
  const dir = folder();
  const locked = join(dir, 'locked');
  mkdirSync(locked, { mode: 0o500 });
  const server = await ownServer('copy_none', { BACKUP_DIR: locked });
  try {
    expect((await fetch(`${server.baseURL}/api/health`)).ok).toBe(true);
    const said = server.lines.filter((l) => l.includes('[Backups]'));
    expect(said).toHaveLength(1);
    expect(said[0]).toContain('no copies of the database are made');
    expect(readdirSync(locked)).toEqual([]);
    chmodSync(locked, 0o700);
  } finally {
    await server.stop();
  }
});
