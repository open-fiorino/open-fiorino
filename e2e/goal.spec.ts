import { expect, type Page, test } from '@playwright/test';
import { addMonths, shiftMonth } from '../apps/api/src/common/dates';
import { joinHousehold, noSidewaysScroll, setLevel, signUp, sql, upload, xtbFile } from './helpers';
import { call } from './home';

const today = new Date().toISOString().slice(0, 10);
const month = today.slice(0, 7);
/** Twelve deposits of 500 zł in the last year; a purchase for 1000 zł. */
const deposits = (n = 12): Parameters<typeof xtbFile>[0] => [
  ['Deposit', null, `${addMonths(today, -24)}T08:00:00`, 1000, 'Blik'],
  ['Stock purchase', 'AAA.PL', `${addMonths(today, -24)}T10:00:00`, -1000, 'OPEN BUY 10 @ 100.00'],
  ...Array.from({ length: n }, (_, i): Parameters<typeof xtbFile>[0][number] => [
    'Deposit',
    null,
    `${addMonths(today, -i)}T08:00:00`,
    500,
    'Blik',
  ]),
];
interface View {
  goal: { amount: number; month: string; monthly: number | null; yearly: number } | null;
  value: number;
  pace: { monthly: number; months: number } | null;
  silent: string[];
  outlook: { status: string; reached: string | null; needed: number | null } | null;
}
const view = (page: Page) => call<View>(page.request, 'GET', '/api/investments/goal');
async function synced(page: Page) {
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
}

test('a goal is set, changed and removed, and says if it is on time @phone', async ({ page }) => {
  await signUp(page);
  await upload(page.request, xtbFile(deposits()));
  await synced(page);
  await page.goto('/investments');
  const card = page.getByTestId('goal');
  await expect(card).toHaveCount(0);
  await page.getByRole('button', { name: 'Ustal cel' }).click();
  const dialog = page.getByRole('dialog', { name: 'Cel inwestycyjny' });
  await expect(dialog.getByText(/Twoja średnia, teraz 500,00/)).toBeVisible();
  await dialog.getByLabel('Ile chcesz mieć').fill('100000');
  await dialog.getByLabel('Do kiedy').fill(shiftMonth(month, 12));
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(dialog).toBeHidden();
  await expect(card.getByRole('heading', { name: /^Cel: 100 000 zł/ })).toBeVisible();
  await expect(card).toContainText('W tym tempie nie zdążysz.');
  await expect(card).toContainText('średnio z 12 miesięcy');
  const { value, outlook, pace } = await view(page);
  expect(pace).toEqual({ monthly: 500, months: 12 });
  expect(outlook!.needed).toBeCloseTo((100_000 - value) / 12, 1);
  const p = await (await page.request.get('/api/investments/portfolio')).json();
  expect(value).toBe(p.totals.value);
  await noSidewaysScroll(page);

  await card.getByRole('button', { name: 'Zmień cel' }).click();
  await dialog.getByLabel('Wpłata miesięcznie').fill('9000');
  await dialog.getByLabel('Zwrot w roku').fill('5');
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(card).toContainText('Zdążysz na czas.');
  await expect(card).toContainText('zwrot 5,0% w roku');
  await page.reload();
  await expect(card).toContainText('Zdążysz na czas.');
  const copy = await (await page.request.get('/api/account/export')).text();
  expect(copy).toContain('investment_goals');

  await card.getByRole('button', { name: 'Zmień cel' }).click();
  await dialog.getByLabel('Ile chcesz mieć').fill('10');
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(card).toContainText('Cel osiągnięty.');
  await card.getByRole('button', { name: 'Zmień cel' }).click();
  await dialog.getByRole('button', { name: 'Usuń cel' }).click();
  await expect(page.getByRole('button', { name: 'Ustal cel' })).toBeVisible();
  expect((await view(page)).goal).toBeNull();
});

test('a month that has passed, and one that may not be picked', async ({ page }) => {
  await signUp(page);
  await upload(page.request, xtbFile(deposits()));
  const put = (m: string) =>
    page.request.put('/api/investments/goal', { data: { amount: 1e6, month: m, monthly: null } });
  expect((await put(month)).status()).toBe(400);
  expect((await put(shiftMonth(month, 1))).status()).toBe(204);
  const { householdId } = await call<{ householdId: number }>(page.request, 'GET', '/api/auth/me');
  await sql('UPDATE investment_goals SET month = $1 WHERE household_id = $2', [
    `${shiftMonth(month, -1)}-01`,
    householdId,
  ]);
  expect((await view(page)).outlook).toMatchObject({ status: 'passed', needed: null });
  await synced(page);
  await page.goto('/investments');
  await expect(page.getByTestId('goal')).toContainText('Ten miesiąc już minął');
});

test('money moved between own accounts is no payment, and an account without payments asks for an amount', async ({
  page,
}) => {
  await signUp(page);
  await upload(page.request, xtbFile(deposits()));
  await synced(page);
  const other: Parameters<typeof xtbFile>[0] = [
    ['Deposit', null, `${addMonths(today, -1)}T08:00:00`, 700, 'Przelew z konta'],
  ];
  await upload(page.request, xtbFile(other, '1000002'));
  expect((await view(page)).pace!.monthly).toBeCloseTo(500 + 700 / 12, 2);
  const [first] = await call<{ id: number }[]>(page.request, 'GET', '/api/investments/portfolio').then(
    (p) => (p as unknown as { accounts: { id: number }[] }).accounts,
  );
  await call(page.request, 'POST', '/api/investments/operations', {
    accountId: first!.id,
    items: [{ type: 'withdrawal', date: addMonths(today, -1), amount: 700 }],
  });
  expect((await view(page)).pace!.monthly).toBe(500);

  await upload(
    page.request,
    xtbFile([['Stock purchase', 'BBB.PL', `${today}T10:00:00`, -100, 'OPEN BUY 1 @ 100']], '1000003'),
  );
  const silent = await view(page);
  expect(silent.pace).toBeNull();
  expect(silent.silent).toHaveLength(1);
  await call(page.request, 'PUT', '/api/investments/goal', {
    amount: 1e6,
    month: shiftMonth(month, 24),
    monthly: null,
  });
  await synced(page);
  await page.goto('/investments');
  await expect(page.getByTestId('goal')).toContainText(
    'Podaj wpłatę miesięczną, bo w historii nie widać wpłat',
  );
});

test('everybody at home sees the goal against what they see; only the administrator changes it', async ({
  browser,
  page,
}) => {
  await signUp(page);
  await upload(page.request, xtbFile(deposits()));
  await synced(page);
  const body = { amount: 1e6, month: shiftMonth(month, 24), monthly: null };
  await call(page.request, 'PUT', '/api/investments/goal', body);
  const { householdId } = await call<{ householdId: number }>(page.request, 'GET', '/api/auth/me');
  const [viewer, child, stranger] = await Promise.all([1, 2, 3].map(() => browser.newPage()));
  for (const p of [viewer!, child!, stranger!]) await signUp(p);
  const id = await joinHousehold(viewer!, householdId, 'viewer');
  await joinHousehold(child!, householdId, 'child');
  const mine = await view(page);
  expect(await view(viewer!)).toEqual(mine);
  expect((await viewer!.request.put('/api/investments/goal', { data: body })).status()).toBe(403);
  expect((await viewer!.request.delete('/api/investments/goal')).status()).toBe(403);
  expect((await view(child!)).goal).toBeNull();
  expect((await view(stranger!)).goal).toBeNull();
  await call(stranger!.request, 'DELETE', '/api/investments/goal');
  expect(await view(page)).toEqual(mine);

  // Another account comes, hidden from the viewer: nothing moves for them.
  await upload(
    page.request,
    xtbFile(
      [
        ['Deposit', null, `${addMonths(today, -2)}T08:00:00`, 1200, 'Blik'],
        ['Stock purchase', 'CCC.PL', `${addMonths(today, -2)}T10:00:00`, -1200, 'OPEN BUY 12 @ 100'],
      ],
      '1000009',
    ),
  );
  const [a] = await sql<{ id: number }>('SELECT max(id) AS id FROM broker_accounts WHERE household_id = $1', [
    householdId,
  ]);
  await setLevel(id, 'broker', a!.id, 'hidden');
  await synced(page);
  expect((await view(page)).value).toBeGreaterThan(mine.value);
  expect(await view(viewer!)).toEqual(mine);
  await viewer!.goto('/investments');
  await expect(viewer!.getByTestId('goal')).toBeVisible();
  await expect(viewer!.getByRole('button', { name: 'Zmień cel' })).toHaveCount(0);
});
