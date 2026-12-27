import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import pg from 'pg';

/** The move to paired transfers, on a database with own transfers marked by the app and by hand. */

const PAIRS = '202612271900_transfer_pairs.sql';
const MIGRATIONS = 'apps/api/migrations';
const base = new URL(
  process.env['E2E_DATABASE_URL'] ?? 'postgres://openfiorino:openfiorino@127.0.0.1:5442/openfiorino_e2e',
);
const name = `${base.pathname.slice(1).replace(/_e2e$/, '')}_pairs_e2e`;

async function admin(sql: string) {
  const db = new pg.Client({ connectionString: new URL('/postgres', base).href });
  await db.connect();
  await db.query(sql);
  await db.end();
}

test.afterAll(() => admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`));

test('transfers marked by hand stay transfers and known pairs point at each other', async () => {
  await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin(`CREATE DATABASE ${name}`);
  const db = new pg.Client({ connectionString: new URL(`/${name}`, base).href });
  await db.connect();
  const files = readdirSync(MIGRATIONS)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  for (const file of files.filter((f) => f < PAIRS))
    await db.query(readFileSync(`${MIGRATIONS}/${file}`, 'utf8'));

  const [{ id: home }] = (await db.query(`INSERT INTO households DEFAULT VALUES RETURNING id`)).rows;
  const account = async (n: string) =>
    (await db.query(`INSERT INTO bank_accounts (household_id, name) VALUES ($1, $2) RETURNING id`, [home, n]))
      .rows[0].id;
  const [daily, savings] = [await account('Codzienne'), await account('Oszczędności')];
  const tx = async (
    accountId: string,
    date: string,
    amount: number,
    by: 'auto' | 'user' | null,
    other: string | null = null,
  ) =>
    (
      await db.query(
        `INSERT INTO bank_tx (account_id, source, fingerprint, date, amount, transfer, transfer_by, transfer_account_id)
         VALUES ($1, 'manual', gen_random_uuid()::text, $2, $3, $4, $5, $6) RETURNING id`,
        [accountId, date, amount, by !== null, by, other],
      )
    ).rows[0].id as string;
  const out = await tx(daily, '2026-12-10', -500, 'auto', savings);
  const into = await tx(savings, '2026-12-11', 500, 'auto', daily);
  const alone = await tx(daily, '2026-12-12', -70, 'auto', savings);
  const byHand = await tx(daily, '2026-12-13', -90, 'user');
  const plain = await tx(daily, '2026-12-14', -20, null);

  for (const file of files.filter((f) => f >= PAIRS))
    await db.query(readFileSync(`${MIGRATIONS}/${file}`, 'utf8'));
  const rows = (
    await db.query(
      `SELECT id, transfer, transfer_by AS by, transfer_account_id AS account, transfer_tx_id AS pair
       FROM bank_tx ORDER BY id`,
    )
  ).rows;
  await db.end();
  expect(rows).toEqual([
    { id: out, transfer: true, by: 'auto', account: savings, pair: into },
    { id: into, transfer: true, by: 'auto', account: daily, pair: out },
    { id: alone, transfer: true, by: 'auto', account: savings, pair: null },
    { id: byHand, transfer: true, by: 'user', account: null, pair: null },
    { id: plain, transfer: false, by: null, account: null, pair: null },
  ]);
});
