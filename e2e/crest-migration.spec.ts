import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import pg from 'pg';

/** The move to the crest of five rules, on a database with badges, streaks and picks from before. */

const CREST = '202612262200_crest_of_rules.sql';
const MIGRATIONS = 'apps/api/migrations';
const base = new URL(
  process.env['E2E_DATABASE_URL'] ?? 'postgres://openfiorino:openfiorino@127.0.0.1:5442/openfiorino_e2e',
);
const name = `${base.pathname.slice(1).replace(/_e2e$/, '')}_crest_e2e`;

async function admin(sql: string) {
  const db = new pg.Client({ connectionString: new URL('/postgres', base).href });
  await db.connect();
  await db.query(sql);
  await db.end();
}

test.afterAll(() => admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`));

test('the migration keeps every award, turns badges that prove a rule into it and drops picks that went', async () => {
  await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin(`CREATE DATABASE ${name}`);
  const db = new pg.Client({ connectionString: new URL(`/${name}`, base).href });
  await db.connect();
  const files = readdirSync(MIGRATIONS).sort();
  for (const file of files.filter((f) => f.endsWith('.sql') && f < CREST))
    await db.query(readFileSync(`${MIGRATIONS}/${file}`, 'utf8'));

  const [{ id: home }] = (await db.query(`INSERT INTO households DEFAULT VALUES RETURNING id`)).rows;
  const [{ id: ola }] = (
    await db.query(
      `INSERT INTO users (email, name, household_id, role) VALUES ('ola@example.com', 'Ola', $1, 'owner') RETURNING id`,
      [home],
    )
  ).rows;
  const award = (user: number | null, badge: string, level: number, on: string) =>
    db.query(
      `INSERT INTO badge_awards (household_id, user_id, badge, level, earned_on, members) VALUES ($1, $2, $3, $4, $5, $6)`,
      [home, user, badge, level, on, [ola]],
    );
  await award(null, 'cushion', 1, '2024-01-31');
  await award(null, 'cushion', 2, '2024-05-31');
  await award(null, 'cushion', 3, '2025-02-28');
  await award(ola, 'retirement', 1, '2023-04-01');
  await award(ola, 'longDistance', 1, '2025-01-02');
  await award(ola, 'hotMonth', 1, '2022-03-03');
  await award(ola, 'firstPurchase', 1, '2020-01-02');
  await db.query(
    `INSERT INTO badge_months (household_id, user_id, streak, month, members) VALUES ($1, $2, 'sun', '2025-01-01', $3), ($1, $2, 'orchard', '2025-01-01', $3)`,
    [home, ola, [ola]],
  );
  await db.query(`INSERT INTO badge_prefs (user_id, streaks, seen_at) VALUES ($1, '{sun}', now())`, [ola]);
  await db.query(
    `INSERT INTO public_profiles (user_id, crest, badges, top) VALUES ($1, true, true, '{brokerAccount,firstPurchase,hotMonth,steelNerves}')`,
    [ola],
  );
  await db.query(`UPDATE households SET badges_at = now()`);
  const all = `SELECT id, user_id IS NULL AS home, badge, level, earned_on::text AS on, created_at FROM badge_awards ORDER BY id`;
  const before = (await db.query(all)).rows;

  await db.query(readFileSync(`${MIGRATIONS}/${CREST}`, 'utf8'));

  const after = (await db.query(all)).rows;
  expect(after.slice(0, before.length)).toEqual(before);
  const rules = after.slice(before.length).map((a) => [a.home ? 'home' : 'ola', a.badge, a.level, a.on]);
  expect(rules.toSorted()).toEqual([
    ['home', 'safetyCushion', 1, '2024-05-31'],
    ['ola', 'futureAccount', 1, '2023-04-01'],
    ['ola', 'patience', 1, '2023-01-02'],
  ]);
  expect((await db.query('SELECT streak FROM badge_months ORDER BY streak')).rows).toEqual([
    { streak: 'orchard' },
    { streak: 'sun' },
  ]);
  expect((await db.query('SELECT top FROM public_profiles')).rows).toEqual([
    { top: ['firstPurchase', 'steelNerves'] },
  ]);
  expect((await db.query('SELECT seen_at FROM badge_prefs')).rows).toEqual([{ seen_at: null }]);
  expect((await db.query('SELECT badges_at FROM households')).rows).toEqual([{ badges_at: null }]);
  await db.end();
});
