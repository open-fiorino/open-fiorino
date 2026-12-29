import { type APIRequestContext, expect, type Page } from '@playwright/test';
import { joinHousehold, mbankFile, setLevel, signUp, upload, uploadBank, xtbFile } from './helpers';
import { onDay } from './on-day';

/** What the dashboard counts, compared with the screens it speaks for, on invented data of December 2026. */
const DAY = '2026-12-22';

/** The story is told on 2026-12-22. */
const test = onDay(DAY);
const SAVINGS = '22 1140 2004 0000 3002 0000 0002';

const get = async (r: APIRequestContext, url: string) => {
  const answer = await r.get(url);
  expect(answer.ok(), url).toBe(true);
  return answer.json();
};
const post = async (r: APIRequestContext, url: string, data: object) => {
  const answer = await r.post(url, { data });
  expect(answer.ok(), await answer.text()).toBe(true);
  return answer.json();
};
const dashboard = (page: Page, day = DAY) => get(page.request, `/api/dashboard?day=${day}`);
const settled = (page: Page) =>
  expect
    .poll(async () => (await get(page.request, '/api/investments/portfolio')).syncing, { timeout: 20_000 })
    .toBe(false);
/** The investments of the dashboard once no price fetch runs; any other test may start one on the same server. */
const calmInvestments = async (page: Page) => {
  let investments: { syncing: boolean } | undefined;
  await expect
    .poll(async () => (investments = (await dashboard(page)).investments)?.syncing, { timeout: 20_000 })
    .toBe(false);
  return investments;
};

const envelope = async (page: Page, name: string, amount: number) => {
  await post(page.request, '/api/envelopes', { month: '2026-12', name, amount });
  const categories = await get(page.request, '/api/bank/categories');
  return categories.find((c: { name: string }) => c.name === name).id as number;
};
const spend = async (page: Page, accountId: number, date: string, amount: number, categoryId?: number) =>
  (
    await post(page.request, '/api/bank/transactions', {
      accountId,
      date,
      amount,
      description: `Zakup ${date}`,
      categoryId,
    })
  ).id as number;

test('the number left, the pace and the amount a day are those of Envelopes, and an installment changes none of them', async ({
  page,
}) => {
  await signUp(page);
  const { id: account } = await post(page.request, '/api/bank/accounts', { name: 'Konto' });
  const food = await envelope(page, 'Jedzenie', 1000);
  await spend(page, account, '2026-12-03', -200.5, food);
  await spend(page, account, '2026-12-10', -99.5, food);
  await spend(page, account, '2026-12-11', -70);

  const same = async () => {
    const [d, e] = [await dashboard(page), await get(page.request, '/api/envelopes?month=2026-12')];
    expect(d.budget).toMatchObject({ left: e.totals.left, spent: e.totals.spent, amount: e.totals.amount });
    // Envelopes count the days from today, and the test runs on any day.
    expect(d.budget.perDay).toBe(Math.floor((e.totals.left * 100) / 10) / 100);
    expect(d.budget.days).toHaveLength(22);
    expect(d.budget.days.at(-1)).toBe(e.totals.spent);
    expect(d.budget.previous).toBeNull();
    return d.budget;
  };
  const before = await same();
  expect(before).toMatchObject({ left: 700, spent: 300, state: 'ok' });
  expect([0, 2, 8, 9].map((i) => before.days[i])).toEqual([0, 200.5, 200.5, 300]);

  await post(page.request, '/api/loans', {
    name: 'Kredyt',
    amount: 100_000,
    firstDue: '2024-01-15',
    months: 120,
    rate: 5,
    kind: 'equal',
    accountId: account,
  });
  const [loan] = await get(page.request, '/api/loans');
  // It lands in the category of the envelope and still counts as an installment.
  await spend(page, account, '2026-12-15', -loan.firstPayment, food);
  expect(await same()).toEqual({ ...before, pool: expect.any(Number) });
});

test('without envelopes it has this month and the whole one before', async ({ page }) => {
  await signUp(page);
  const { id } = await post(page.request, '/api/bank/accounts', { name: 'Konto' });
  await spend(page, id, '2026-12-02', -30);
  await spend(page, id, '2026-12-22', -12.4);
  expect((await dashboard(page)).budget.previous).toBeNull();
  await spend(page, id, '2026-11-02', -50);
  await spend(page, id, '2026-11-30', -25);
  const { budget } = await dashboard(page);
  expect(budget.days).toHaveLength(22);
  expect([budget.days[0], budget.days[1], budget.days[21]]).toEqual([0, 30, 42.4]);
  expect(budget.previous).toHaveLength(30);
  expect([budget.previous[21], budget.previous[29]]).toEqual([50, 75]);
});

test('payments ahead: confirmed ones only, and their sum before the next income', async ({ page }) => {
  await signUp(page);
  // Three equal charges: a proposal nobody has confirmed.
  const rows = ['2026-12-05', '2026-11-05', '2026-10-05'].map(
    (d) => [d, 'SIŁOWNIA PRZYKŁAD', '', -99] as [string, string, string, number],
  );
  expect((await uploadBank(page.request, mbankFile(rows))).ok()).toBe(true);
  const bills = await get(page.request, `/api/bills?day=${DAY}`);
  expect(bills.proposals).toHaveLength(1);
  expect((await dashboard(page)).ahead).toEqual({ next: [], income: null, amount: 0 });

  const bill = (name: string, anchor: string, amount: number, kind = 'payment') =>
    post(page.request, '/api/bills', { name, anchor, amount, kind, cycle: 'monthly' });
  await bill('Przedszkole', '2026-12-30', 820);
  await bill('Czynsz', '2027-01-02', 780);
  await bill('Prąd', '2027-01-04', 210.5);
  await bill('Woda', '2027-01-08', 60);
  const { ahead } = await dashboard(page);
  expect(ahead.next.map((x: { name: string; date: string }) => [x.name, x.date])).toEqual([
    ['Przedszkole', '2026-12-30'],
    ['Czynsz', '2027-01-02'],
    ['Prąd', '2027-01-04'],
  ]);
  expect(ahead).toMatchObject({ income: null, amount: 820 });
  await bill('Wypłata', '2027-01-04', 7000, 'income');
  expect((await dashboard(page)).ahead).toMatchObject({ income: '2027-01-04', amount: 1600 });
});

test('accounts: the sum of the month, a line as long as the statements, and none without a balance', async ({
  page,
}) => {
  await signUp(page);
  const file = mbankFile([
    ['2026-12-20', 'Zakup', '', -100, 900],
    ['2026-12-01', 'Wypłata', '', 600, 1000],
  ]);
  expect((await uploadBank(page.request, file)).ok()).toBe(true);
  const { id: cash } = await post(page.request, '/api/bank/accounts', { name: 'Bez salda' });
  await spend(page, cash, '2026-12-03', -40);
  const one = await dashboard(page);
  expect(one.accounts).toMatchObject({ change: 500, line: [900] });

  // Money moved between two accounts changes nothing.
  const other = mbankFile([['2026-11-10', 'Wpływ', '', 50, 250]], SAVINGS, 'drugie.csv');
  expect((await uploadBank(page.request, other)).ok()).toBe(true);
  const two = await dashboard(page);
  expect(two.accounts.balance).toBe(1150);
  expect(two.accounts).toMatchObject({ change: 500, line: [1150] });
});

test('investments: a deposit does not change the result of the month', async ({ page }) => {
  await signUp(page);
  const { accountId } = await (
    await upload(
      page.request,
      xtbFile([
        ['Deposit', null, '2024-01-02T08:00:00', 5000, 'Blik'],
        ['Stock purchase', 'AAA.PL', '2024-01-02T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
      ]),
    )
  ).json();
  await settled(page);
  const before = (await calmInvestments(page)) as { line: number[]; change: number | null };
  expect(before.line).toHaveLength(12);
  expect(before.change).not.toBeNull();
  await post(page.request, '/api/investments/operations', {
    accountId,
    items: [{ type: 'deposit', date: '2026-12-10', amount: 2500 }],
  });
  expect(await calmInvestments(page)).toEqual(before);
});

test('loans: principal and overpayments of the month; one shared by its balance has no change', async ({
  browser,
}) => {
  const [ola, jan] = [await browser.newPage(), await browser.newPage()];
  await signUp(ola);
  await signUp(jan);
  const { householdId } = await get(ola.request, '/api/auth/me');
  const janId = await joinHousehold(jan, householdId, 'owner');
  const { id } = await post(ola.request, '/api/loans', {
    name: 'Kredyt',
    amount: 12_000,
    firstDue: '2026-01-15',
    months: 24,
    rate: 0,
    kind: 'equal',
  });
  await post(ola.request, `/api/loans/${id}/events`, {
    type: 'overpayment',
    date: '2026-12-18',
    amount: 300,
    effect: 'shorter',
  });
  const { loans } = await dashboard(ola);
  expect(loans.change).toBe(-800);
  expect(loans.line).toHaveLength(12);
  expect(loans.line.slice(-2)).toEqual([6500, 5700]);

  await setLevel(janId, 'loan', id, 'balance');
  const seen = await dashboard(jan);
  expect(seen.loans).toEqual({ count: 1, balance: 5700, change: null, line: [] });
  await setLevel(janId, 'loan', id, 'hidden');
  expect((await dashboard(jan)).loans).toBeNull();
  await ola.close();
  await jan.close();
});

test('a hidden purchase stands on no day, and a child is told only of what is theirs', async ({
  browser,
}) => {
  const [ola, jan, kid] = await Promise.all([1, 2, 3].map(() => browser.newPage()));
  for (const p of [ola, jan, kid]) await signUp(p);
  const { householdId } = await get(ola.request, '/api/auth/me');
  const janId = await joinHousehold(jan, householdId, 'owner');
  const kidId = await joinHousehold(kid, householdId, 'child');
  const { id: account } = await post(ola.request, '/api/bank/accounts', { name: 'Konto' });
  const gifts = await envelope(ola, 'Prezenty', 500);
  await spend(ola, account, '2026-12-04', -20, gifts);
  const secret = await spend(ola, account, '2026-12-17', -389.37, gifts);
  await ola.request.patch(`/api/bank/accounts/${account}`, { data: { balance: 1000, balanceDate: DAY } });
  await post(ola.request, '/api/bills', {
    name: 'Czynsz',
    anchor: '2026-12-28',
    amount: 700,
    cycle: 'monthly',
  });
  const hidden = { data: { hiddenFrom: [janId], until: null } };
  expect((await ola.request.put(`/api/bank/transactions/${secret}/privacy`, hidden)).status()).toBe(204);

  expect((await dashboard(ola)).budget.days.at(-1)).toBe(409.37);
  const seen = await dashboard(jan);
  expect(new Set(seen.budget.days)).toEqual(new Set([0, 20]));
  expect(seen.budget.spent).toBe(20);
  // The sum of the month still agrees with the balance, as "Wydatki osobiste" do.
  expect(seen.accounts.change).toBe(-409.37);
  expect(JSON.stringify(seen)).not.toContain('2026-12-17');

  await setLevel(kidId, 'bank', account, 'balance');
  const child = await dashboard(kid);
  expect(child.budget).toMatchObject({ envelopes: [], pool: null, previous: null });
  expect(child.budget.days.every((x: number) => x === 0)).toBe(true);
  expect(child.ahead).toEqual({ next: [], income: null, amount: 0 });
  expect(child.accounts).toMatchObject({ change: null, line: [] });
  for (const p of [ola, jan, kid]) await p.close();
});
