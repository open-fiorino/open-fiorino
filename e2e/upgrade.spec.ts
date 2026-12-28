import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import pg from 'pg';

/**
 * Every earlier version of the database, holding a row in each table, upgrades to the same schema
 * as an empty database does. Catches a new NOT NULL column without a default, a backfill that
 * breaks on real rows, or a migration that only works on an empty table.
 */

const MIGRATIONS = 'apps/api/migrations';
const FILES = readdirSync(MIGRATIONS)
  .filter((f) => f.endsWith('.sql'))
  .sort();
const base = new URL(
  process.env['E2E_DATABASE_URL'] ?? 'postgres://openfiorino:openfiorino@127.0.0.1:5442/openfiorino_e2e',
);
const prefix = `${base.pathname.slice(1).replace(/_e2e$/, '')}_up`;
const url = (name: string) => new URL(`/${name}`, base).href;

async function on<T>(db: string, work: (c: pg.Client) => Promise<T>): Promise<T> {
  const c = new pg.Client({ connectionString: url(db) });
  await c.connect();
  try {
    return await work(c);
  } finally {
    await c.end();
  }
}
const admin = (sql: string) => on('postgres', (c) => c.query(sql));

async function migrate(db: string): Promise<string[]> {
  const before = process.env['DATABASE_URL'];
  process.env['DATABASE_URL'] = url(db);
  try {
    const { migrate } = await import('../apps/api/dist/db/migrate.js');
    return await migrate();
  } finally {
    process.env['DATABASE_URL'] = before;
  }
}

const SCHEMA = `
  SELECT 'column ' || table_name || '.' || column_name || ' ' || data_type || ' ' || is_nullable
         || ' ' || coalesce(column_default, '') AS item
    FROM information_schema.columns WHERE table_schema = 'public'
  UNION ALL
  SELECT 'constraint ' || conrelid::regclass || ' ' || conname || ' ' || pg_get_constraintdef(oid)
    FROM pg_constraint WHERE connamespace = 'public'::regnamespace
  UNION ALL
  SELECT 'index ' || indexdef FROM pg_indexes WHERE schemaname = 'public'
  UNION ALL
  SELECT 'type ' || t.typname || ' ' || e.enumlabel
    FROM pg_type t JOIN pg_enum e ON e.enumtypid = t.oid
  ORDER BY item`;
const schema = (db: string) =>
  on(db, async (c) => (await c.query<{ item: string }>(SCHEMA)).rows.map((r) => r.item));

const SAMPLE: Record<string, string> = {
  text: "'Ola'",
  'character varying': "'Ola'",
  character: "'EUR'",
  integer: '1',
  bigint: '1',
  smallint: '1',
  numeric: '12.34',
  'double precision': '1.5',
  real: '1.5',
  boolean: 'false',
  date: "'2026-01-01'",
  'timestamp with time zone': "'2026-03-29 01:30+01'",
  'timestamp without time zone': "'2026-10-25 02:30'",
  jsonb: "'{}'",
  json: "'{}'",
  bytea: "'\\x00'",
  uuid: "'00000000-0000-4000-8000-000000000001'",
  ARRAY: "'{}'",
};

/** Values for text columns whose CHECK is a pattern, keyed by the pattern as Postgres prints it. */
const PATTERNS: [string, (row: number) => string][] = [['^\\d{4}-Q[1-4]$', (row) => `'2026-Q${row + 1}'`]];

interface Column {
  name: string;
  type: string;
  required: boolean;
  parent: string | null;
  checks: string | null;
}

/** Values worth trying for a column: a parent row; else nothing, what its CHECK names, a typical value. */
function candidates(col: Column, row: number): string[] {
  const empty = col.required ? [] : ['NULL'];
  if (col.parent) return [`(SELECT ${col.parent} LIMIT 1)`, `(SELECT ${col.parent} DESC LIMIT 1)`, ...empty];
  const kind = col.type.endsWith('[]') ? 'ARRAY' : col.type.replace(/\(.*\)/, '');
  const checks = col.checks ?? '';
  const named = /text|char/.test(kind)
    ? [...checks.matchAll(/'((?:[^']|'')*)'::/g)].map((m) => `'${m[1]}'`)
    : [];
  const numbers = /int|numeric/.test(kind) ? [...checks.matchAll(/\b\d+(?:\.\d+)?\b/g)].map((m) => m[0]) : [];
  const typical = SAMPLE[kind]?.replace(/^'(Ola|0+-)/, `'$1${row}`) ?? 'NULL';
  const shaped = PATTERNS.filter(([p]) => checks.includes(p)).map(([, sample]) => sample(row));
  return [...new Set([...empty, ...shaped, ...named, typical, ...numbers])];
}

function* combinations(options: string[][], limit: number): Generator<string[]> {
  const at = options.map(() => 0);
  for (let n = 0; n < limit; n++) {
    yield options.map((o, i) => o[at[i]]);
    let i = 0;
    while (i < at.length && ++at[i] === options[i].length) at[i++] = 0;
    if (i === at.length) return;
  }
}

const COLUMNS = `
  SELECT a.attname AS name, format_type(a.atttypid, a.atttypmod) AS type, a.attnotnull AS required,
         (SELECT format('%I FROM %s ORDER BY %1$I', fa.attname, k.confrelid::regclass)
            FROM pg_constraint k
            JOIN pg_attribute fa ON fa.attrelid = k.confrelid AND fa.attnum = k.confkey[1]
           WHERE k.conrelid = a.attrelid AND k.contype = 'f' AND k.conkey[1] = a.attnum) AS parent,
         (SELECT string_agg(pg_get_constraintdef(k.oid), ' ')
            FROM pg_constraint k
           WHERE k.conrelid = a.attrelid AND k.contype = 'c' AND a.attnum = ANY(k.conkey)) AS checks
    FROM pg_attribute a
   WHERE a.attrelid = $1::regclass AND a.attnum > 0 AND NOT a.attisdropped
     AND a.attidentity = '' AND a.attgenerated = ''
     AND (a.attnotnull AND NOT a.atthasdef
          OR EXISTS (SELECT 1 FROM pg_constraint k
                      WHERE k.conrelid = a.attrelid AND k.contype IN ('f', 'c') AND a.attnum = ANY(k.conkey)))
   ORDER BY a.attnum`;

/** Puts two invented rows in every empty table it can, so the next migration meets real data; returns the tables left empty. */
async function fill(db: string): Promise<string[]> {
  return on(db, async (c) => {
    const tables = (
      await c.query<{ t: string }>(
        `SELECT table_name AS t FROM information_schema.tables
          WHERE table_schema = 'public' AND table_type = 'BASE TABLE' AND table_name <> 'migrations'`,
      )
    ).rows.map((r) => r.t);
    const rows = async (t: string) => (await c.query(`SELECT 1 FROM "${t}" LIMIT 2`)).rowCount ?? 0;
    const why = new Map<string, string>();
    for (let pass = 0; pass < 4; pass++) {
      for (const t of tables) {
        const row = await rows(t);
        if (row === 2) continue;
        const cols = (await c.query<Column>(COLUMNS, [`"${t}"`])).rows;
        const names = cols.map((col) => `"${col.name}"`).join(', ');
        for (const values of combinations(
          cols.map((col) => candidates(col, row)),
          1000,
        )) {
          try {
            await c.query(
              cols.length
                ? `INSERT INTO "${t}" (${names}) VALUES (${values.join(', ')})`
                : `INSERT INTO "${t}" DEFAULT VALUES`,
            );
            break;
          } catch (e) {
            why.set(t, (e as Error).message);
          }
        }
      }
    }
    const empty: string[] = [];
    for (const t of tables) if (!(await rows(t))) empty.push(`${t}: ${why.get(t)}`);
    return empty;
  });
}

test.describe.configure({ mode: 'serial' });

test.afterAll(async () => {
  const left = await on('postgres', (c) =>
    c.query<{ datname: string }>('SELECT datname FROM pg_database WHERE datname LIKE $1', [`${prefix}%`]),
  );
  for (const { datname } of left.rows) await admin(`DROP DATABASE IF EXISTS ${datname} WITH (FORCE)`);
});

test('an empty database gets every migration once', async () => {
  const db = `${prefix}_empty_e2e`;
  await admin(`DROP DATABASE IF EXISTS ${db} WITH (FORCE)`);
  await admin(`CREATE DATABASE ${db}`);
  expect(await migrate(db)).toEqual(FILES);
  expect(await migrate(db)).toEqual([]);
});

test('every earlier version with data upgrades to the same schema as a new database', async () => {
  test.setTimeout(240_000);
  const fresh = `${prefix}_fresh_e2e`;
  await admin(`DROP DATABASE IF EXISTS ${fresh} WITH (FORCE)`);
  await admin(`CREATE DATABASE ${fresh}`);
  await migrate(fresh);
  const target = await schema(fresh);

  // One database grows version by version with rows in every table; a copy of each version is upgraded.
  const old = `${prefix}_old_e2e`;
  await admin(`DROP DATABASE IF EXISTS ${old} WITH (FORCE)`);
  await admin(`CREATE DATABASE ${old}`);
  await on(old, (c) =>
    c.query('CREATE TABLE migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())'),
  );
  let empty: string[] = [];
  const upgrades: Promise<void>[] = [];
  const check = async (k: number, db: string) => {
    expect(await migrate(db), `upgrade from ${FILES[k - 1]}`).toEqual(FILES.slice(k));
    expect(await schema(db), `schema after upgrade from ${FILES[k - 1]}`).toEqual(target);
    await admin(`DROP DATABASE ${db} WITH (FORCE)`);
  };
  for (let k = 1; k < FILES.length; k++) {
    await on(old, async (c) => {
      await c.query(readFileSync(`${MIGRATIONS}/${FILES[k - 1]}`, 'utf8'));
      await c.query('INSERT INTO migrations (name) VALUES ($1)', [FILES[k - 1]]);
    });
    empty = await fill(old);
    const copy = `${prefix}_from${k}_e2e`;
    await admin(`DROP DATABASE IF EXISTS ${copy} WITH (FORCE)`);
    await admin(`CREATE DATABASE ${copy} TEMPLATE ${old}`);
    // Upgrades of a few versions at a time; the next version is made meanwhile.
    upgrades.push(check(k, copy));
    if (upgrades.length >= 4) await Promise.all(upgrades.splice(0));
  }
  await Promise.all(upgrades);
  expect(empty, 'tables the invented rows could not reach').toEqual([]);
});
