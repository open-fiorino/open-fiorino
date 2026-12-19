import { type ChildProcess, spawn } from 'node:child_process';
import { randomBytes, scryptSync } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
import { expect, request, test } from '@playwright/test';
import pg from 'pg';

/**
 * A database from before households, upgraded by the app on start, gives the same sums as before.
 * The numbers below are what the code before the change answered for `fixtures/before-households.sql`,
 * with the euro account counted in zloty since (fake NBP rate: 4 zł).
 */

const HOUSEHOLDS = '202612221215_households.sql';
const MIGRATIONS = 'apps/api/migrations';
const base = new URL(process.env['E2E_DATABASE_URL'] ?? 'postgres://bilans:bilans@127.0.0.1:5442/bilans_e2e');
const name = `${base.pathname.slice(1).replace(/_e2e$/, '')}_mig_e2e`;
const port = Number(process.env['E2E_PORT'] ?? 4410) + 100;

async function admin(sql: string) {
  const db = new pg.Client({ connectionString: new URL('/postgres', base).href });
  await db.connect();
  await db.query(sql);
  await db.end();
}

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

  app = spawn('node', ['apps/api/dist/main.js'], {
    env: { ...process.env, PORT: String(port), DATABASE_URL: url, FAKE_PRICES: '1', SIGNUP: 'open' },
    stdio: 'ignore',
  });
  const baseURL = `http://127.0.0.1:${port}`;
  await expect
    .poll(
      () =>
        fetch(`${baseURL}/api/health`).then(
          (r) => r.ok,
          () => false,
        ),
      { timeout: 30_000 },
    )
    .toBe(true);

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
  });
  expect((await ola('bank/accounts')).map((a: { balance: number | null }) => a.balance)).toEqual([
    280,
    8400,
    null,
  ]);
  expect((await ola('envelopes?month=2026-12')).totals).toEqual({
    plan: 900,
    spent: 450,
    left: 450,
    unassigned: 80,
    expenses: 530,
    over: 0,
    personal: 0,
  });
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
  expect(dashboard.savings).toEqual({ total: 10670, bank: 9520, investments: 1150, skipped: 1 });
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
  });
  expect((await tomek('envelopes?month=2026-12')).envelopes.map((e: { name: string }) => e.name)).toEqual([
    'Zakupy',
  ]);
  expect((await tomek('loans')).map((l: { name: string }) => l.name)).toEqual(['Auto']);
  expect((await tomek('investments/portfolio')).accounts).toEqual([]);
});
