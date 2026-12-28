import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { apiToken, joinHousehold, mcp, setLevel, signUp } from './helpers';

const today = new Date().toISOString().slice(0, 10);
/** The day `n` days from today, back when negative. */
const day = (n: number) =>
  new Date(Date.parse(`${today}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const monthEnd = (iso: string) => {
  const d = new Date(`${iso.slice(0, 7)}-01T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + 1, 0);
  return d.toISOString().slice(0, 10);
};
const g = (x: number) => Math.round(x * 100);
/** An amount as the app writes it, whatever spaces it uses. */
const zl = (x: number) =>
  new RegExp(
    x
      .toFixed(2)
      .replace('.', ',')
      .replace(/\B(?=(\d{3})+(?!\d))/g, '\\s'),
  );

const json = async (r: APIRequestContext, path: string) => {
  const answer = await r.get(`/api/${path}`);
  expect(answer.ok(), `${path}: ${await answer.text()}`).toBe(true);
  return answer.json();
};
const send = async (r: APIRequestContext, method: 'post' | 'put', path: string, data: unknown) => {
  const answer = await r[method](`/api/${path}`, { data });
  expect(answer.ok(), `${path}: ${await answer.text()}`).toBe(true);
  return answer.json();
};
async function account(page: Page, name = 'Konto codzienne') {
  const { id } = await send(page.request, 'post', 'bank/accounts', { name });
  return id as number;
}
async function tx(page: Page, accountId: number, date: string, amount: number, description: string) {
  return (await send(page.request, 'post', 'bank/transactions', { accountId, date, amount, description }))
    .id as number;
}
const DEPOSIT = { bank: 'Bank Przykładowy', amount: 10_000, rate: 6, months: 3, capitalization: 'end' };

test('a deposit with the proposed transfer leaves spending and wealth does not jump @phone', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  // The start is far enough back for a month to end in between, and in the year of today when it can.
  const start = day(-40);
  const year = Number(start.slice(0, 4));
  const id = await account(page);
  await tx(page, id, day(-70), 25_000, 'Wypłata');
  await tx(page, id, day(-41), -500, 'Zakupy');
  const moved = await tx(page, id, start, -10_000, 'Przelew na lokatę');
  await r.patch(`/api/bank/accounts/${id}`, { data: { balance: 14_500, balanceDate: today } });
  const report = `reports/${year}?day=${today}`;
  const spent = async () =>
    (await json(r, `bank/transactions/totals?from=${start}&to=${start}`)).expenses as number;
  expect(await spent()).toBe(10_000);
  const before = (await json(r, report)).net.points as { date: string; total: number }[];

  await page.goto('/accounts');
  await page.getByRole('link', { name: 'Dodaj lokatę' }).click();
  await page.getByLabel('Bank', { exact: true }).fill('Bank Przykładowy');
  await page.getByLabel('Kwota', { exact: true }).fill('10000');
  await page.getByLabel('Oprocentowanie w skali roku').fill('6');
  await page.getByLabel('Pierwszy dzień').fill(start);
  await page.getByLabel('Na ile miesięcy').fill('3');
  const expected = await json(
    r,
    `deposits/outlook?amount=10000&rate=6&startOn=${start}&months=3&capitalization=end`,
  );
  const outlook = page.getByTestId('outlook');
  await expect(outlook.getByTestId('outlook-total')).toHaveText(zl(expected.atEnd));
  await expect(outlook.getByTestId('outlook-tax')).toContainText(expected.tax.toFixed(2).replace('.', ','));
  const proposed = page.getByTestId('start-transfer').getByRole('button', { name: /Konto codzienne/ });
  await expect(proposed).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page).toHaveURL(/\/accounts\/deposits\/\d+$/);
  await expect(page.getByTestId('start-tx')).toContainText('Konto codzienne');

  // The transfer is an own one now: out of spending, and the money stays in wealth.
  expect(await spent()).toBe(0);
  const [row] = (await json(r, `bank/transactions?account=${id}&q=lokat`)).items;
  expect(row).toMatchObject({ id: moved, transfer: true });
  const after = (await json(r, report)).net.points as { date: string; total: number; deposits: number }[];
  const startEnd = monthEnd(start);
  for (const [i, p] of after.entries()) {
    if (p.date < start) {
      expect(p.total).toBe(before[i]!.total);
      expect(p.deposits).toBe(0);
    } else {
      // Only the interest after tax is added; the 10 000 that left the account is back.
      expect(g(p.total) - g(before[i]!.total)).toBe(g(p.deposits));
      expect(p.deposits).toBeGreaterThan(10_000);
      expect(p.deposits).toBeLessThan(10_120);
    }
  }
  expect(after.some((p) => p.date === startEnd)).toBe(true);

  // The list, the dashboard and Reports say the same today.
  const list = await json(r, 'deposits');
  const dashboard = await json(r, `dashboard?day=${today}`);
  expect(list.total).toBe(list.deposits[0].value);
  expect(dashboard.deposits.value).toBe(list.total);
  const now = (await json(r, `reports/${today.slice(0, 4)}?day=${today}`)).net.points.at(-1);
  expect(now).toMatchObject({ date: today, deposits: list.total });
  await page.goto('/accounts');
  const card = page.getByTestId('deposits');
  await expect(card.getByRole('link', { name: 'Bank Przykładowy' })).toBeVisible();
  await expect(card.getByTestId('deposits-sum')).toHaveText(zl(list.total));
  await page.goto('/dashboard');
  await expect(page.getByTestId('deposits')).toContainText('Na lokatach');
});

test('a deposit is paid out, renewed and broken early, each with what came back', async ({ page }) => {
  await signUp(page);
  const r = page.request;
  const id = await account(page);
  await tx(page, id, day(-200), 50_000, 'Wypłata');

  // Paid out: past its last day it waits, and the money that came back is proposed.
  const paid = await send(r, 'post', 'deposits', { ...DEPOSIT, owner: 'shared', startOn: day(-100) });
  const ended = await json(r, `deposits/${paid.id}`);
  expect(ended.status).toBe('waiting');
  const back = await tx(page, id, day(-100 + 92), ended.full.outlook.atEnd, 'Zwrot lokaty');
  const due = (await json(r, 'reminders')).due;
  expect(due).toContainEqual(
    expect.objectContaining({ kind: 'deposit', link: `/accounts/deposits/${paid.id}` }),
  );
  await page.goto(`/accounts/deposits/${paid.id}`);
  await expect(page.getByTestId('waiting')).toBeVisible();
  await page.getByTestId('end').click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Wypłacona' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('button', { name: /Konto codzienne/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByTestId('received')).toContainText('wypłacona');
  await expect(page.getByTestId('end-tx')).toContainText('Konto codzienne');
  const [income] = (await json(r, `bank/transactions?account=${id}&q=Zwrot`)).items;
  expect(income).toMatchObject({ id: back, transfer: true });
  const closed = await json(r, `deposits/${paid.id}`);
  expect(closed).toMatchObject({ status: 'closed', value: null, full: { outcome: 'paid' } });
  expect((await json(r, 'reminders')).due).not.toContainEqual(expect.objectContaining({ kind: 'deposit' }));

  // Renewed: a new deposit of the amount at the end begins, on new terms.
  const renewed = await send(r, 'post', 'deposits', { ...DEPOSIT, owner: 'shared', startOn: day(-95) });
  await page.goto(`/accounts/deposits/${renewed.id}`);
  await page.getByTestId('end').click();
  await dialog.getByRole('button', { name: 'Odnowiona' }).click();
  await dialog.getByLabel('Oprocentowanie w skali roku').fill('5');
  await dialog.getByLabel('Na ile miesięcy').fill('6');
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByRole('link', { name: 'Poprzednia lokata' })).toBeVisible();
  const next = Number(/deposits\/(\d+)$/.exec(page.url())![1]);
  const fresh = await json(r, `deposits/${next}`);
  const old = await json(r, `deposits/${renewed.id}`);
  expect(fresh.full).toMatchObject({ amount: old.full.outlook.atEnd, rate: 5, renewedFrom: renewed.id });
  expect(fresh.full.startOn).toBe(old.full.closedOn);
  expect(old.full).toMatchObject({ outcome: 'renewed', renewedTo: next });

  // Broken early: what the bank gives back is proposed, and the deposit stops counting that day.
  const broken = await send(r, 'post', 'deposits', { ...DEPOSIT, owner: 'shared', startOn: day(-30) });
  await page.goto(`/accounts/deposits/${broken.id}`);
  await page.getByTestId('end').click();
  await expect(dialog.getByRole('button', { name: 'Zerwana' })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByLabel('Ile wróciło')).toHaveValue(/10\s?000/);
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByTestId('received')).toContainText('zerwana');
  expect(await json(r, `deposits/${broken.id}`)).toMatchObject({ status: 'closed', value: null });
  // And it can be undone.
  await page.getByTestId('reopen').click();
  await expect(page.getByTestId('end')).toBeVisible();
  expect((await json(r, `deposits/${broken.id}`)).status).toBe('open');

  await page.goto('/accounts');
  await page.getByText('Zakończone lokaty: 2').click();
  await expect(page.getByText(/wypłacona/)).toBeVisible();
});

test('who sees only the balance, a child and a stranger see what they should', async ({
  browser,
  page,
  baseURL,
}) => {
  await signUp(page);
  const me = await json(page.request, 'auth/me');
  const deposit = await send(page.request, 'post', 'deposits', {
    ...DEPOSIT,
    bank: 'Bank Tajny Przykład',
    amount: 12_345.67,
    owner: me.id,
    startOn: day(-20),
  });
  const value = (await json(page.request, 'deposits')).total;

  const adult = await browser.newPage();
  await signUp(adult);
  const adultId = await joinHousehold(adult, me.householdId, 'importer');
  const child = await browser.newPage();
  await signUp(child);
  await joinHousehold(child, me.householdId, 'child');
  const stranger = await browser.newPage();
  await signUp(stranger);

  const { client, call } = await mcp(baseURL!, await apiToken(adult.request, 'read'));
  const seen = async (p: Page) => ({
    list: await json(p.request, 'deposits'),
    one: (await p.request.get(`/api/deposits/${deposit.id}`)).status(),
    // A child downloads nothing at all.
    export: await p.request
      .get('/api/account/export')
      .then(async (e) => (e.ok() ? ((await e.json()).tables.deposits ?? []) : [])),
    search: (await json(p.request, 'search?q=Tajny')).deposits,
    report: (await json(p.request, `reports/${today.slice(0, 4)}?day=${today}`)).net.points.at(-1).deposits,
  });

  // In full by default, as a bank account.
  const full = await seen(adult);
  expect(full.list.deposits[0]).toMatchObject({ id: deposit.id, level: 'full' });
  expect(full.one).toBe(200);
  expect(full.export).toHaveLength(1);
  expect(full.search).toEqual([{ id: deposit.id, name: 'Bank Tajny Przykład' }]);
  expect(full.report).toBe(value);
  expect((await call('list_deposits')).data.total).toBe(value);

  // Only the balance: the value counts on the list, nothing else is told.
  await setLevel(adultId, 'deposit', deposit.id, 'balance');
  const balance = await seen(adult);
  expect(balance.list.deposits).toEqual([
    expect.objectContaining({ id: deposit.id, level: 'balance', full: null, endOn: null, canChange: false }),
  ]);
  expect(balance.list.total).toBe(value);
  expect(JSON.stringify(balance.list)).not.toMatch(/12345\.67|"rate"/);
  expect(balance).toMatchObject({ one: 404, export: [], search: [], report: 0 });
  expect((await call('list_deposits')).data.deposits[0].full).toBeNull();

  // Hidden: for this person it does not exist.
  await setLevel(adultId, 'deposit', deposit.id, 'hidden');
  const hidden = await seen(adult);
  expect(hidden).toMatchObject({
    list: { deposits: [], total: 0 },
    one: 404,
    export: [],
    search: [],
    report: 0,
  });
  expect(JSON.stringify((await call('list_deposits')).data)).not.toContain('Tajny');
  await client.close();

  // A child sees another's deposit only when it is shown to them; a stranger never.
  for (const p of [child, stranger]) {
    const s = await seen(p);
    expect(s).toMatchObject({
      list: { deposits: [], total: 0 },
      one: 404,
      export: [],
      search: [],
      report: 0,
    });
    expect(
      (
        await p.request.post(`/api/deposits/${deposit.id}/end`, {
          data: { outcome: 'paid', closedOn: today, received: 1 },
        })
      ).status(),
    ).toBeGreaterThanOrEqual(403);
  }
  await page.goto(`/accounts/deposits/${deposit.id}`);
  await expect(page.getByTestId('value')).toBeVisible();
  await child.goto(`/accounts/deposits/${deposit.id}`);
  await expect(child.getByText('Nie ma takiej lokaty.')).toBeVisible();
});
