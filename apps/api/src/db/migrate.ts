import { readdir, readFile } from 'node:fs/promises';
import pg from 'pg';
import { databaseUrl } from './db.service.js';

const DIR = new URL('../../migrations/', import.meta.url);

/** Applies every migrations/*.sql not applied yet, by file name, each in its own transaction. */
export async function migrate(): Promise<string[]> {
  const client = new pg.Client({ connectionString: databaseUrl() });
  await client.connect();
  try {
    await client.query('SELECT pg_advisory_lock(4400)');
    await client.query(
      'CREATE TABLE IF NOT EXISTS migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())',
    );
    const done = new Set((await client.query('SELECT name FROM migrations')).rows.map((r) => r.name));
    const todo = (await readdir(DIR)).filter((f) => f.endsWith('.sql') && !done.has(f)).sort();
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
