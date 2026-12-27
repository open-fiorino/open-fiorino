import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';
import { CannotStart } from '../common/cannot-start.js';
import { databaseUrl } from './db.service.js';

const DIR = new URL('../../migrations/', import.meta.url);

/** Migrations this version of the app has. */
export const known = async () => (await readdir(DIR)).filter((f) => f.endsWith('.sql')).sort();

/** What tells the database from the one this version makes: migrations it lacks and ones from a newer app. */
export async function difference(): Promise<{ missing: string[]; unknown: string[] }> {
  const client = new pg.Client({ connectionString: databaseUrl() });
  await client.connect();
  try {
    const [{ made }] = (await client.query(`SELECT to_regclass('migrations') IS NOT NULL AS made`)).rows;
    const done: string[] = made
      ? (await client.query('SELECT name FROM migrations ORDER BY name')).rows.map((r) => r.name)
      : [];
    const own = await known();
    return { missing: own.filter((f) => !done.includes(f)), unknown: done.filter((f) => !own.includes(f)) };
  } finally {
    await client.end();
  }
}

/**
 * Applies every migrations/*.sql not applied yet, by file name, each in its own transaction. Leaves a database from a
 * newer app alone. `before` runs first when a database with data is about to change; when it throws, nothing changes.
 */
export async function migrate(before?: (() => Promise<void>) | null): Promise<string[]> {
  const client = new pg.Client({ connectionString: databaseUrl() });
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock(4400)');
    await client.query(
      'CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())',
    );
    const done = new Set((await client.query('SELECT name FROM migrations')).rows.map((r) => r.name));
    const own = await known();
    const newer = [...done].filter((f) => !own.includes(f));
    if (newer.length)
      throw new CannotStart(
        `The database is from a newer version of the app (it has ${newer.join(', ')}). Nothing was changed. Update the app, or restore a copy made before the update.`,
      );
    const todo = own.filter((f) => !done.has(f));
    if (todo.length && done.size && before) await before();
    for (const name of todo) {
      const sql = await readFile(new URL(name, DIR), 'utf8');
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO migrations (name) VALUES ($1)', [name]);
        await client.query('COMMIT');
      } catch (e) {
        await client.query('ROLLBACK');
        throw new Error(`migration ${name} failed`, { cause: e });
      }
    }
    return todo;
  } finally {
    await client.end();
  }
}
