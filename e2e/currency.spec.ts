import { expect, type Page, test } from '@playwright/test';
import { noSidewaysScroll, signUp } from './helpers';

// Fake NBP rates: 4 zł on weekdays, none on weekends; CZK never has one.
const FRIDAY = '2026-12-11';
const SATURDAY = '2026-12-12';

async function account(page: Page, name: string, currency: string): Promise<number> {
  const r = await page.request.post('/api/bank/accounts', { data: { name, currency } });
  expect(r.ok()).toBe(true);
  return (await r.json()).id;
}

async function spend(page: Page, accountId: number, date: string, amount: number, description: string) {
  const r = await page.request.post('/api/bank/transactions', {
    data: { accountId, date, amount, description },
  });
  expect(r.ok()).toBe(true);
}

const totals = async (page: Page) =>
  (await page.request.get(`/api/bank/transactions/totals?from=${FRIDAY}&to=${SATURDAY}`)).json();

test('spending in euro counts in zloty at the NBP rate of its day, a weekend at Friday’s @phone', async ({
  page,
}) => {
  await signUp(page);
  const pln = await account(page, 'Konto w złotych', 'PLN');
  const eur = await account(page, 'Konto w euro', 'EUR');
  await spend(page, pln, FRIDAY, -100, 'Zakupy spożywcze');
  await spend(page, eur, FRIDAY, -10, 'Kawa w Wiedniu');
  await spend(page, eur, SATURDAY, -50, 'Muzeum w Wiedniu');
  await spend(page, eur, SATURDAY, 20, 'Zwrot za bilet');

  await expect.poll(async () => (await totals(page)).noRate, { timeout: 20_000 }).toBe(0);
  expect(await totals(page)).toMatchObject({ expenses: 340, income: 80, count: 4, foreign: 3, noRate: 0 });

  const month = await (await page.request.get('/api/envelopes?month=2026-12')).json();
  expect(month.totals.expenses).toBe(340);
  expect(month.noRate).toBe(0);
  const report = await (await page.request.get('/api/reports/2026')).json();
  const december = report.flow.months.find((m: { month: string }) => m.month === '2026-12');
  expect(december).toMatchObject({ income: 80, expenses: 340 });

  await page.goto(`/transactions?from=${FRIDAY}&to=${SATURDAY}`);
  await expect(page.locator('ui-stat', { hasText: 'Wydatki' })).toContainText('−340,00 zł');
  const museum = page.getByRole('row', { name: /Muzeum w Wiedniu/ });
  await expect(museum).toContainText('−50,00 EUR');
  // One number in a cell: zloty are a column of their own while there is room for it.
  const zloty = museum.getByRole('cell', { name: '−200,00 zł', includeHidden: true });
  if (page.viewportSize()!.width > 1000) await expect(zloty).toBeVisible();
  else await expect(zloty).toBeHidden();
  await expect(page.getByText(/po kursie NBP z dnia transakcji/)).toBeVisible();
  await noSidewaysScroll(page);
});

test('an amount without an NBP rate stays visible and is named, not counted as zero', async ({ page }) => {
  await signUp(page);
  const pln = await account(page, 'Konto w złotych', 'PLN');
  const czk = await account(page, 'Konto w koronach', 'CZK');
  await spend(page, pln, FRIDAY, -100, 'Zakupy spożywcze');
  await spend(page, czk, FRIDAY, -300, 'Obiad w Pradze');

  expect(await totals(page)).toMatchObject({ expenses: 100, count: 2, noRate: 1 });
  const month = await (await page.request.get('/api/envelopes?month=2026-12')).json();
  expect(month.noRate).toBe(1);
  const report = await (await page.request.get('/api/reports/2026')).json();
  expect(report.skipped.noRate).toBe(1);

  await page.goto(`/transactions?from=${FRIDAY}&to=${SATURDAY}`);
  const lunch = page.getByRole('row', { name: /Obiad w Pradze/ });
  await expect(lunch).toContainText('−300,00 CZK');
  await expect(lunch).toContainText('bez kursu NBP');
  await expect(page.locator('ui-notice').filter({ hasText: 'bez kursu NBP (1)' })).toBeVisible();
});

test('net worth in the report counts a euro account at the NBP rate of the month end', async ({ page }) => {
  await signUp(page);
  const eur = await account(page, 'Konto w euro', 'EUR');
  const czk = await account(page, 'Konto w koronach', 'CZK');
  await spend(page, eur, FRIDAY, 100, 'Wpłata');
  await spend(page, czk, FRIDAY, 300, 'Wpłata');
  for (const id of [eur, czk]) {
    const r = await page.request.patch(`/api/bank/accounts/${id}`, {
      data: { balance: 100, balanceDate: FRIDAY },
    });
    expect(r.ok()).toBe(true);
  }
  const report = async () => (await page.request.get('/api/reports/2026?day=2026-12-22')).json();
  await expect.poll(async () => (await report()).net.points.at(-1).bank, { timeout: 20_000 }).toBe(400);
  const r = await report();
  expect(r.skipped).toMatchObject({ otherCurrency: 1, noBalance: 0 });

  await page.goto('/reports?year=2026');
  await expect(
    page.getByText(/konta w innej walucie bez kursu NBP w sumie oszczędności \(1\)/),
  ).toBeVisible();
});
