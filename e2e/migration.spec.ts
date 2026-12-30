import type { ChildProcess } from 'node:child_process';
import { randomBytes, scryptSync } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { expect, request, test } from '@playwright/test';
import pg from 'pg';
import { freePort, launch, ready } from './app-process';

/**
 * A database from before households, upgraded by the app on start, gives the same sums as before.
 * The numbers below are what the code before the change answered for `fixtures/before-households.sql`,
 * with the euro account counted in zloty since (fake NBP rate: 4 zł).
 */

const HOUSEHOLDS = '202612221215_households.sql';
const MIGRATIONS = 'apps/api/migrations';
const base = new URL(
  process.env['E2E_DATABASE_URL'] ?? 'postgres://openfiorino:openfiorino@127.0.0.1:5442/openfiorino_e2e',
);
const name = `${base.pathname.slice(1).replace(/_e2e$/, '')}_mig_e2e`;

async function admin(sql: string) {
  const db = new pg.Client({ connectionString: new URL('/postgres', base).href });
  await db.connect();
  await db.query(sql);
  await db.end();
}

// One worker, so the cleanup of one test never drops the database of the other.
test.describe.configure({ mode: 'serial' });

let app: ChildProcess | undefined;

test.afterAll(async () => {
  app?.kill();
  await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
});

test('an old database keeps every sum after moving to households', async () => {
  test.setTimeout(60_000);
  await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin(`CREATE DATABASE ${name}`);
  const url = new URL(`/${name}`, base).href;
  const db = new pg.Client({ connectionString: url });
  await db.connect();
  await db.query('CREATE TABLE migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())');
  for (const file of readdirSync(MIGRATIONS)
    .sort()
    .filter((f) => f.endsWith('.sql') && f < HOUSEHOLDS)) {
    await db.query(readFileSync(`${MIGRATIONS}/${file}`, 'utf8'));
    await db.query('INSERT INTO migrations (name) VALUES ($1)', [file]);
  }
  await db.query(readFileSync('e2e/fixtures/before-households.sql', 'utf8'));
  const salt = randomBytes(16);
  await db.query('UPDATE users SET password_hash = $1', [
    `${salt.toString('hex')}:${scryptSync('correct-horse', salt, 64).toString('hex')}`,
  ]);
  await db.end();

  const port = await freePort();
  const { FORCE_COLOR: _, ...inherited } = process.env;
  const run = launch({
    ...inherited,
    PORT: String(port),
    DATABASE_URL: url,
    FAKE_PRICES: '1',
    SIGNUP: 'open',
    NO_COLOR: '1',
  });
  app = run.app;
  await ready(run, port);
  const baseURL = `http://127.0.0.1:${port}`;

  const as = async (email: string) => {
    const api = await request.newContext({ baseURL });
    expect((await api.post('/api/auth/login', { data: { email, password: 'correct-horse' } })).ok()).toBe(
      true,
    );
    return async (path: string) => {
      const r = await api.get(`/api/${path}`);
      expect(r.status(), path).toBe(200);
      return r.json();
    };
  };

  const ola = await as('ola@example.com');
  expect(await ola('auth/me')).toMatchObject({ name: 'Ola', household: 'Dom Oli', role: 'owner' });
  await expect.poll(async () => (await ola('bank/transactions/totals')).noRate, { timeout: 20_000 }).toBe(0);
  expect(await ola('bank/transactions/totals')).toEqual({
    expenses: 610,
    income: 4000,
    count: 7,
    transfers: 1,
    foreign: 1,
    noRate: 0,
    duplicates: 0,
    net: 3250,
  });
  expect((await ola('bank/accounts')).map((a: { balance: number | null }) => a.balance)).toEqual([
    280,
    8400,
    null,
  ]);
  const month = await ola('envelopes?month=2026-12');
  expect(month.totals).toMatchObject({ amount: 900, spent: 450, left: 450, over: 0 });
  expect([month.unassigned.amount, month.money.spent]).toEqual([80, 530]);
  // Copied starting rules nobody touched are gone, for the shared list; a changed one and an own one stay.
  expect((await ola('bank/rules')).map((r: { pattern: string }) => r.pattern)).toEqual([
    'lidl',
    'warzywniak',
  ]);
  expect(
    (await ola('bank/transactions?q=biedronka')).items.map((t: { category: string }) => t.category),
  ).toEqual(['Jedzenie i zakupy', 'Jedzenie i zakupy']);
  const portfolio = await ola('investments/portfolio');
  expect(portfolio.totals).toMatchObject({
    value: 1150,
    cost: 800,
    realized: 20,
    income: 20,
    total: 390,
    bought: 900,
  });
  expect(portfolio.accounts.map((a: { value: number }) => a.value)).toEqual([600, 550]);
  expect((await ola('investments/operations')).total).toBe(5);
  // The price source Ola changed before stays with her home, with the same quotes.
  expect(
    portfolio.holdings.map((h: { symbol: string; priceSymbol: string | null; name: string }) => [
      h.symbol,
      h.priceSymbol,
      h.name,
    ]),
  ).toEqual([
    ['AAA.PL', null, 'AAA'],
    ['BBB.PL', 'BBQ.WA', 'BBB'],
  ]);
  expect(portfolio.accounts.map((a: { broker: string; wrapper: string }) => [a.broker, a.wrapper])).toEqual([
    ['xtb', 'regular'],
    ['other', 'ike'],
  ]);
  expect((await ola('investments/operations?source=file')).total).toBe(4);
  expect((await ola('investments/portfolio?type=ike')).totals).toMatchObject({ value: 550, cost: 400 });
  expect((await ola('loans/1')).totals).toEqual({
    interest: 349416.82,
    overpayments: 10000,
    count: 328,
    end: '2047-04-15',
  });
  const dashboard = await ola('dashboard?day=2026-12-22');
  expect(dashboard.accounts).toMatchObject({ balance: 9520, skipped: 1 });
  expect(dashboard.investments.value).toBe(1150);
  expect(dashboard.budget.spent).toBe(450);
  expect((await ola('imports')).total).toBe(3);
  const data = (await ola('account/export')).tables;
  expect([data.bank_tx.length, data.broker_ops.length, data.envelope_plans.length]).toEqual([7, 5, 3]);

  const tomek = await as('tomek@example.com');
  expect(await tomek('auth/me')).toMatchObject({ household: 'Nasz dom', role: 'owner' });
  expect(await tomek('bank/transactions/totals')).toEqual({
    expenses: 42,
    income: 0,
    count: 1,
    transfers: 0,
    foreign: 0,
    noRate: 0,
    duplicates: 0,
    net: -42,
  });
  expect((await tomek('envelopes?month=2026-12')).envelopes.map((e: { name: string }) => e.name)).toEqual([
    'Zakupy',
  ]);
  expect((await tomek('loans')).map((l: { name: string }) => l.name)).toEqual(['Auto']);
  expect((await tomek('investments/portfolio')).accounts).toEqual([]);
});

test('names, price sources and ISINs move from the shared table to the homes that hold the share; managers import', async () => {
  const file = '202612241500_household_instruments.sql';
  const target = `${name.replace(/_e2e$/, '')}_names_e2e`;
  await admin(`DROP DATABASE IF EXISTS ${target} WITH (FORCE)`);
  await admin(`CREATE DATABASE ${target}`);
  const db = new pg.Client({ connectionString: new URL(`/${target}`, base).href });
  await db.connect();
  try {
    for (const f of readdirSync(MIGRATIONS)
      .sort()
      .filter((f) => f.endsWith('.sql') && f < file))
      await db.query(readFileSync(`${MIGRATIONS}/${f}`, 'utf8'));
    await db.query(`
      INSERT INTO households (id, name) OVERRIDING SYSTEM VALUE VALUES (1, 'Holds'), (2, 'Holds too'), (3, 'Holds nothing');
      INSERT INTO broker_accounts (id, household_id, broker, number, name, currency) OVERRIDING SYSTEM VALUE
        VALUES (1, 1, 'xtb', '1', 'A', 'PLN'), (2, 2, 'xtb', '2', 'B', 'PLN');
      INSERT INTO instruments (id, symbol, name, currency, yahoo_symbol, price_status) OVERRIDING SYSTEM VALUE VALUES
        (11, 'AAA.PL', 'Name from a file', 'PLN', NULL, 'ok'), (12, 'BBB.PL', 'BBB.PL', 'EUR', 'bbb.de', 'ok'),
        (13, 'ABC0628.PL', 'ABC0628', 'PLN', NULL, 'ok'), (14, 'CCC.PL', 'CCC.PL', 'PLN', NULL, 'ok');
      INSERT INTO prices (instrument_id, date, close) VALUES (11, '2026-01-02', 10), (12, '2026-01-02', 20),
        (13, '2026-01-02', 1010), (14, '2026-01-02', 5);
      INSERT INTO isin_symbols (isin, symbol) VALUES ('PLABC0000011', 'ABC0628.PL'), ('US0378331005', 'AAPL.US');
      INSERT INTO broker_ops (account_id, instrument_id, source, external_id, type, time, quantity, price, amount)
        SELECT a, i, 'file', a || '-' || i, 'buy', '2026-01-02', 1, 10, -10
        FROM (VALUES (1, 11), (1, 12), (1, 13), (2, 11), (2, 14)) AS t(a, i);`);
    await db.query(readFileSync(`${MIGRATIONS}/${file}`, 'utf8'));

    const seen = async (home: number) =>
      (
        await db.query(
          `SELECT i.symbol, i.name, i.yahoo_symbol AS yahoo, i.currency, i.price_status AS status, p.close::float8
           FROM instruments_of($1) i LEFT JOIN prices p ON p.instrument_id = i.source_id
           WHERE i.id IN (11, 12, 13, 14) ORDER BY i.id`,
          [home],
        )
      ).rows.map((r) => Object.values(r));
    expect(await seen(1)).toEqual([
      ['AAA.PL', 'Name from a file', null, 'PLN', 'ok', 10],
      ['BBB.PL', 'BBB.PL', 'bbb.de', 'EUR', 'ok', 20],
      ['ABC0628.PL', 'ABC0628', null, 'PLN', 'ok', 1010],
      ['CCC.PL', 'CCC.PL', null, 'PLN', 'ok', 5],
    ]);
    expect((await seen(2))[0]).toEqual(['AAA.PL', 'Name from a file', null, 'PLN', 'ok', 10]);
    expect(await seen(3)).toEqual([
      ['AAA.PL', 'AAA.PL', null, 'PLN', 'ok', 10],
      ['BBB.PL', 'BBB.PL', null, null, 'pending', null],
      ['ABC0628.PL', 'ABC0628.PL', null, 'PLN', 'pending', null],
      ['CCC.PL', 'CCC.PL', null, 'PLN', 'ok', 5],
    ]);
    // Who managed the home together with its owner only imports and exports now; nobody gains a right.
    await db.query(`
      INSERT INTO users (household_id, email, name, password_hash, role)
        VALUES (1, 'a@example.com', 'A', 'x', 'owner'), (1, 'b@example.com', 'B', 'x', 'manager'),
               (1, 'c@example.com', 'C', 'x', 'viewer'), (1, 'd@example.com', 'D', 'x', 'child');
      INSERT INTO invites (household_id, token_hash, email, role, created_by, expires_at)
        SELECT 1, 'x', 'e@example.com', 'manager', min(id), now() FROM users;`);
    await db.query(readFileSync(`${MIGRATIONS}/202612241700_three_roles.sql`, 'utf8'));
    expect((await db.query('SELECT role FROM users ORDER BY id')).rows.map((r) => r.role)).toEqual([
      'owner',
      'importer',
      'viewer',
      'child',
    ]);
    expect((await db.query('SELECT role FROM invites')).rows).toEqual([{ role: 'importer' }]);
    expect((await db.query('SELECT isin, symbol FROM isin_symbols')).rows).toEqual([
      { isin: 'US0378331005', symbol: 'AAPL.US' },
    ]);
  } finally {
    await db.end();
    await admin(`DROP DATABASE IF EXISTS ${target} WITH (FORCE)`);
  }
});

test('homes from before keep their way of budgeting; a new one starts without a budget', async () => {
  const file = '202612292130_new_homes_without_budget.sql';
  const target = `${name.replace(/_e2e$/, '')}_budget_e2e`;
  await admin(`DROP DATABASE IF EXISTS ${target} WITH (FORCE)`);
  await admin(`CREATE DATABASE ${target}`);
  const db = new pg.Client({ connectionString: new URL(`/${target}`, base).href });
  await db.connect();
  try {
    for (const f of readdirSync(MIGRATIONS)
      .sort()
      .filter((f) => f.endsWith('.sql') && f < file))
      await db.query(readFileSync(`${MIGRATIONS}/${f}`, 'utf8'));
    await db.query(`
      INSERT INTO households (id, name) OVERRIDING SYSTEM VALUE VALUES (1, 'No row'), (2, 'Envelopes'), (3, 'Split');
      INSERT INTO saving_methods (household_id, budget, jars) VALUES (2, 'envelopes', true), (3, '503020', false);`);
    await db.query(readFileSync(`${MIGRATIONS}/${file}`, 'utf8'));
    expect(
      (
        await db.query(
          'SELECT household_id::int AS household_id, budget, jars FROM saving_methods ORDER BY 1',
        )
      ).rows,
    ).toEqual([
      { household_id: 1, budget: 'envelopes', jars: false },
      { household_id: 2, budget: 'envelopes', jars: true },
      { household_id: 3, budget: '503020', jars: false },
    ]);
    await db.query(`INSERT INTO households (id, name) OVERRIDING SYSTEM VALUE VALUES (4, 'New')`);
    await db.query('INSERT INTO saving_methods (household_id) VALUES (4)');
    expect((await db.query('SELECT budget FROM saving_methods WHERE household_id = 4')).rows).toEqual([
      { budget: 'none' },
    ]);
  } finally {
    await db.end();
    await admin(`DROP DATABASE IF EXISTS ${target} WITH (FORCE)`);
  }
});
