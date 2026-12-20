import { type ChildProcess, spawn } from 'node:child_process';
import { type APIRequestContext, type Browser, expect, type Page, request, test } from '@playwright/test';
import pg from 'pg';
import { FakeImap } from '../apps/api/src/testing/imap-server';
import { writeMail } from '../apps/api/src/testing/mail';
import { apiToken, joinHousehold, mbankFile, mcp, type Role, setLevel, signUp } from './helpers';
import { reliefAccount } from './relief.helpers';

/** What one person at home must not learn about another from any answer, though they share the home. */

interface Person {
  page: Page;
  id: number;
}

const json = async (r: APIRequestContext, path: string) => {
  const answer = await r.get(`/api/${path}`);
  expect(answer.status(), path).toBe(200);
  return answer.json();
};
const post = async (r: APIRequestContext, path: string, data: unknown) => {
  const answer = await r.post(`/api/${path}`, { data });
  expect(answer.ok(), `${path}: ${await answer.text()}`).toBe(true);
  return JSON.parse((await answer.text()) || 'null');
};

/** Ola, the owner, and one more person for each role. */
async function home<R extends Exclude<Role, 'owner'>>(browser: Browser, ola: Page, roles: R[]) {
  await signUp(ola);
  const { householdId } = await json(ola.request, 'auth/me');
  const others = {} as Record<R, Person>;
  for (const role of roles) {
    const page = await browser.newPage();
    await signUp(page);
    others[role] = { page, id: await joinHousehold(page, householdId, role) };
  }
  return others;
}

test('a child downloads only what its screens show: own envelopes, jars and no payments of the home', async ({
  browser,
  page,
}) => {
  const { child, viewer } = await home(browser, page, ['child', 'viewer']);
  const ola = page.request;
  for (const [name, userId] of [
    ['Kieszonkowe', child.id],
    ['Tajne wakacje', null],
  ] as const) {
    await post(ola, 'envelopes', {
      month: '2026-12',
      name,
      group: 'fixed',
      plan: 123,
      categoryIds: [],
      userId,
    });
    const jar = await post(ola, 'savings/jars', {
      name: `Słoik ${name}`,
      target: 900,
      monthly: 50,
      due: '2030-12',
      userId,
    });
    await post(ola, `savings/jars/${jar.id}/deposits`, { amount: userId ? 11 : 77, date: '2026-12-01' });
  }
  await post(ola, 'bills', { name: 'Czynsz tajny', amount: 88, cycle: 'monthly', anchor: '2030-01-10' });

  const own = (await json(child.page.request, 'account/export')).tables;
  expect(own.envelopes.map((e: { name: string }) => e.name)).toEqual(['Kieszonkowe']);
  expect(own.envelope_plans).toHaveLength(1);
  expect(own.jars.map((j: { name: string }) => j.name)).toEqual(['Słoik Kieszonkowe']);
  expect(own.jar_deposits.map((d: { amount: number }) => d.amount)).toEqual([11]);
  expect(own.bills).toEqual([]);
  expect(JSON.stringify([own, await json(child.page.request, 'bills')])).not.toMatch(/tajn/i);

  for (const r of [ola, viewer.page.request]) {
    const all = (await json(r, 'account/export')).tables;
    expect([all.envelopes, all.envelope_plans, all.jars, all.jar_deposits].map((t) => t.length)).toEqual([
      2, 2, 2, 2,
    ]);
    expect(all.bills.map((b: { name: string }) => b.name)).toEqual(['Czynsz tajny']);
    expect((await json(r, 'bills')).bills).toHaveLength(1);
  }
});

test('an invited address is in no download', async ({ browser, page }) => {
  const others = await home(browser, page, ['manager', 'viewer', 'child']);
  await post(page.request, 'household/invites', { email: 'tajna.zaproszona@example.com', role: 'viewer' });
  for (const p of [page, ...Object.values(others).map((o) => o.page)]) {
    const text = JSON.stringify(await json(p.request, 'account/export'));
    expect(text).not.toContain('tajna.zaproszona');
  }
});

test('a loan shared as its balance shows the balance and the next installment, nothing of its terms @phone', async ({
  browser,
  page,
  baseURL,
}) => {
  const { manager, child } = await home(browser, page, ['manager', 'child']);
  const ola = page.request;
  const envelope = await post(ola, 'envelopes', {
    month: '2026-12',
    name: 'Koperta raty',
    group: 'fixed',
    plan: 1,
    categoryIds: [],
  });
  const loan = (extra: object) => ({
    name: 'Mieszkanie',
    bank: 'Bank Przykład',
    amount: 312_345,
    firstDue: '2024-01-15',
    months: 347,
    rate: 7.13,
    kind: 'equal',
    ...extra,
  });
  const secret = await post(
    ola,
    'loans',
    loan({
      homeValue: 654_321,
      feePercent: 2.75,
      feeUntil: '2027-05-17',
      costs: [{ kind: 'other', amount: 987.65, way: 'monthly', date: '2024-02-01', until: null }],
      envelopeId: envelope.id,
      payer: 'joint',
    }),
  );
  const open = await post(ola, 'loans', loan({ name: 'Auto', amount: 9000, months: 60, rate: 5 }));
  for (const p of [manager, child]) await setLevel(p.id, 'loan', secret.id, 'balance');

  const mine = (await json(ola, 'loans')).find((l: { id: number }) => l.id === secret.id);
  const left =
    /312345|"rate":7\.13|654321|2\.75|2027-05-17|987\.65|"months":347|Koperta raty|totalInterest":[^0]/;
  for (const p of [manager, child]) {
    const r = p.page.request;
    const list = await json(r, 'loans');
    expect(list.find((l: { id: number }) => l.id === secret.id)).toEqual({
      id: secret.id,
      name: 'Mieszkanie',
      bank: 'Bank Przykład',
      balance: mine.balance,
      payment: mine.payment,
      dueDate: mine.dueDate,
      canChange: false,
      level: 'balance',
    });
    const payoff = await json(r, 'loans/payoff?extra=500');
    expect(payoff.loans.map((l: { id: number }) => l.id)).toEqual(p === manager ? [open.id] : []);
    expect(payoff.skipped).toBe(1);
    const dashboard = await json(r, 'dashboard');
    expect(dashboard.loans.find((l: { id: number }) => l.id === secret.id).terms).toBeNull();
    const bills = await json(r, 'bills');
    const event = bills.events.find((e: { loanId: number | null }) => e.loanId === secret.id);
    expect(event).toMatchObject({ amount: mine.payment, principal: null, interest: null });
    const { client, call } = await mcp(baseURL!, await apiToken(r, 'read'));
    const tool = (await call('list_loans')).data;
    await client.close();
    const answers = JSON.stringify([
      list.filter((l: { id: number }) => l.id === secret.id),
      payoff,
      dashboard.loans,
      bills.events,
      tool.filter((l: { id: number }) => l.id === secret.id),
    ]);
    expect(answers).not.toMatch(left);
    expect(answers).not.toContain(`${mine.interest}`);
  }
  // In full nothing changed.
  expect(mine).toMatchObject({ level: 'full', rate: 7.13, homeValue: 654_321, envelopeName: 'Koperta raty' });
  expect((await json(ola, 'loans/payoff')).skipped).toBe(0);

  await manager.page.goto('/loans');
  const card = manager.page.locator('ui-card', { hasText: 'Mieszkanie' });
  await expect(card.getByText('Widzisz tylko saldo i najbliższą ratę')).toBeVisible();
  await expect(card.getByRole('link', { name: 'Szczegóły' })).toHaveCount(0);
  await expect(card.getByText('Spłacone')).toHaveCount(0);
  await manager.page.goto('/loans/plan');
  await expect(manager.page.getByText(/Plan nie obejmuje kredytów.*\(1\)/)).toBeVisible();
  await child.page.goto('/');
  await expect(child.page.getByTestId('loans')).toContainText('Mieszkanie');
  await expect(child.page.getByTestId('loans')).not.toContainText(/odsetki|spłacony/i);
});

test('a hidden business changes nothing on the IKZE screen of another person', async ({ browser, page }) => {
  const { manager } = await home(browser, page, ['manager']);
  const ola = page.request;
  await reliefAccount(ola, 'ikze', [{ type: 'deposit', date: '2026-03-02', amount: 2000 }]);
  const me = await json(ola, 'auth/me');
  const seen = async (r: APIRequestContext) =>
    (await json(r, 'tax/relief/2026')).people.find((p: { id: number }) => p.id === me.id);
  const without = await seen(manager.page.request);

  const account = await post(ola, 'bank/accounts', { name: 'Konto firmy' });
  await setLevel(manager.id, 'bank', account.id, 'hidden');
  await post(ola, 'businesses', {
    name: 'JDG',
    accountId: account.id,
    tax: 'linear',
    zus: 'full',
    vat: 'monthly',
  });
  expect(await seen(manager.page.request)).toEqual(without);
  expect(await seen(ola)).toMatchObject({
    settings: { form: 'linear', rate: 19, business: true },
    ikze: { limit: 16_956 },
  });
  const save = await ola.put('/api/tax/relief/2026/settings', {
    data: { form: 'linear', rate: 19, business: true },
  });
  expect(save.ok()).toBe(true);
  expect(await seen(manager.page.request)).toEqual(without);

  await setLevel(manager.id, 'bank', account.id, 'full');
  expect(await seen(manager.page.request)).toMatchObject({ settings: { form: 'linear', business: true } });
});

/** The app on its own empty database, checking mail every half a second. */
async function mailServer() {
  const base = new URL(
    process.env['E2E_DATABASE_URL'] ?? 'postgres://bilans:bilans@127.0.0.1:5442/bilans_e2e',
  );
  const name = `${base.pathname.slice(1).replace(/_e2e$/, '')}_mailtimer_e2e`;
  const admin = async (query: string) => {
    const db = new pg.Client({ connectionString: new URL('/postgres', base).href });
    await db.connect();
    await db.query(query);
    await db.end();
  };
  await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin(`CREATE DATABASE ${name}`);
  const port = Number(process.env['E2E_PORT'] ?? 4410) + 200;
  const app: ChildProcess = spawn('node', ['apps/api/dist/main.js'], {
    env: {
      ...process.env,
      PORT: String(port),
      DATABASE_URL: new URL(`/${name}`, base).href,
      FAKE_PRICES: '1',
      SIGNUP: 'open',
      BILANS_SECRET_KEY: 'e2e-only-key-not-a-secret-0123456789',
      MAIL_ALLOW_INTERNAL: '127.0.0.1',
      MAIL_CHECK_MINUTES: '0.01',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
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
  return {
    baseURL,
    stop: async () => {
      app.kill();
      await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    },
  };
}

test('the mailbox of a person without access is not read until the access is back', async () => {
  test.setTimeout(60_000);
  const server = await mailServer();
  const imap = new FakeImap('jan@example.com', 'haslo-aplikacji');
  const port = await imap.start();
  const statement = (day: string, title: string) =>
    writeMail({
      from: 'mBank <wyciagi@bank.example>',
      subject: title,
      files: [
        { name: `${title}.csv`, type: 'text/csv', data: mbankFile([[day, title, 'Sklep', -10]]).buffer },
      ],
    });
  try {
    const [ola, jan] = await Promise.all([1, 2].map(() => request.newContext({ baseURL: server.baseURL })));
    await post(ola!, 'auth/register', { email: 'ola@example.com', password: 'correct-horse', name: 'Ola' });
    const invite = await post(ola!, 'household/invites', { email: 'jan@example.com', role: 'manager' });
    const { id } = await post(jan!, 'auth/join', {
      token: invite.token,
      name: 'Jan',
      password: 'correct-horse',
    });
    const box = {
      host: '127.0.0.1',
      port,
      tls: false,
      username: 'jan@example.com',
      password: 'haslo-aplikacji',
    };
    const saved = await jan!.put('/api/mail/mailbox', {
      data: { ...box, folder: 'INBOX', senders: ['bank.example'] },
    });
    expect(saved.status()).toBe(200);
    const titles = async () =>
      (await json(ola!, 'bank/transactions')).items.map((t: { description: string }) => t.description).sort();
    imap.add(statement('2026-12-01', 'Pierwszy'));
    await expect.poll(titles, { timeout: 15_000 }).toEqual(['Pierwszy']);

    expect((await ola!.post(`/api/household/members/${id}/revoke`)).status()).toBe(204);
    // A check that was just running may still say goodbye to the server.
    await new Promise((r) => setTimeout(r, 1000));
    const [logins, commands] = [imap.logins.length, imap.commands.length];
    imap.add(statement('2026-12-02', 'Drugi'));
    await new Promise((r) => setTimeout(r, 2500));
    expect([imap.logins.length, imap.commands.length]).toEqual([logins, commands]);
    expect(await titles()).toEqual(['Pierwszy']);

    expect((await ola!.post(`/api/household/members/${id}/restore`)).status()).toBe(204);
    await expect.poll(titles, { timeout: 15_000 }).toEqual(['Drugi', 'Pierwszy']);
  } finally {
    await imap.stop();
    await server.stop();
  }
});
