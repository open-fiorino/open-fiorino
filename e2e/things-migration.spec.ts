import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import pg from 'pg';

/** The value of a home typed on a loan becomes a home joined to that loan, worth the same today. */

const THINGS = '202612272100_things.sql';
const MIGRATIONS = 'apps/api/migrations';
const base = new URL(
  process.env['E2E_DATABASE_URL'] ?? 'postgres://openfiorino:openfiorino@127.0.0.1:5442/openfiorino_e2e',
);
const name = `${base.pathname.slice(1).replace(/_e2e$/, '')}_things_e2e`;

async function admin(sql: string) {
  const db = new pg.Client({ connectionString: new URL('/postgres', base).href });
  await db.connect();
  await db.query(sql);
  await db.end();
}

test.afterAll(() => admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`));

test('a home value on a loan becomes one home, seen as the loan was and worth the same today', async () => {
  await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin(`CREATE DATABASE ${name}`);
  const db = new pg.Client({ connectionString: new URL(`/${name}`, base).href });
  await db.connect();
  try {
    for (const file of readdirSync(MIGRATIONS)
      .sort()
      .filter((f) => f.endsWith('.sql') && f < THINGS))
      await db.query(readFileSync(`${MIGRATIONS}/${file}`, 'utf8'));

    const [{ id: home }] = (await db.query(`INSERT INTO households DEFAULT VALUES RETURNING id`)).rows;
    const person = async (email: string, role: string) =>
      (
        await db.query(
          `INSERT INTO users (email, name, household_id, role) VALUES ($1, 'Ola', $2, $3) RETURNING id`,
          [email, home, role],
        )
      ).rows[0].id as number;
    const ola = await person('ola@example.com', 'owner');
    const jan = await person('jan@example.com', 'viewer');
    const loan = async (name: string, homeValue: number | null, more = '') =>
      (
        await db.query(
          `INSERT INTO loans (household_id, user_id, name, amount, first_due, months, rate, kind, home_value ${more ? ', payouts' : ''})
           VALUES ($1, $2, $3, 300000, '2022-03-10', 360, 7, 'equal', $4 ${more ? ', $5' : ''}) RETURNING id`,
          more ? [home, ola, name, homeValue, more] : [home, ola, name, homeValue],
        )
      ).rows[0].id as number;
    const flat = await loan('Mieszkanie', 612_345.67);
    const built = await loan('Dom', 900_000, JSON.stringify([{ date: '2021-05-04', amount: 100000 }]));
    await loan('Auto', null);
    await db.query(`INSERT INTO account_access (user_id, loan_id, level) VALUES ($1, $2, 'hidden')`, [
      jan,
      built,
    ]);

    await db.query(readFileSync(`${MIGRATIONS}/${THINGS}`, 'utf8'));

    const things = (
      await db.query(
        `SELECT id, kind, name, user_id AS owner, bought_on::text AS "boughtOn", price::float8 AS price,
                loan_id AS "loanId", sold_on AS "soldOn"
         FROM things ORDER BY loan_id`,
      )
    ).rows;
    expect(things.map(({ id: _, ...t }) => t)).toEqual([
      {
        kind: 'home',
        name: 'Mieszkanie',
        owner: ola,
        boughtOn: '2022-02-10',
        price: 612_345.67,
        loanId: flat,
        soldOn: null,
      },
      {
        kind: 'home',
        name: 'Dom',
        owner: ola,
        boughtOn: '2021-05-04',
        price: 900_000,
        loanId: built,
        soldOn: null,
      },
    ]);
    const values = (
      await db.query(
        `SELECT thing_id AS id, date::text AS date, value::float8 AS value FROM thing_values ORDER BY thing_id`,
      )
    ).rows;
    const day = (await db.query(`SELECT current_date::text AS day`)).rows[0].day as string;
    expect(values).toEqual([
      { id: things[0].id, date: day, value: 612_345.67 },
      { id: things[1].id, date: day, value: 900_000 },
    ]);
    expect(
      (
        await db.query(
          `SELECT user_id AS "userId", thing_id AS "thingId", level FROM account_access WHERE thing_id IS NOT NULL`,
        )
      ).rows,
    ).toEqual([{ userId: jan, thingId: things[1].id, level: 'hidden' }]);
    expect(
      (
        await db.query(
          `SELECT count(*)::int AS n FROM information_schema.columns WHERE column_name = 'home_value'`,
        )
      ).rows,
    ).toEqual([{ n: 0 }]);

    // Today's value is the one typed on the loan, so net wealth with the home stays as it was, whatever the index says.
    const { worthOn } = await import('../apps/api/dist/things/engine.js');
    const index = [
      { quarter: '2020-Q1', value: 100 },
      { quarter: '2026-Q2', value: 150 },
    ];
    for (const [i, t] of things.entries()) {
      const terms = { ...t, values: [{ date: day, value: values[i].value }] };
      expect(worthOn(terms, index, day)).toEqual({ value: t.price, estimate: null });
    }
  } finally {
    await db.end();
  }
});
