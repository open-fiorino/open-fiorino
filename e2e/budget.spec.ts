import { expect, test } from '@playwright/test';
import { mbankFile, noSidewaysScroll, signUp, uploadBank, viewLink } from './helpers';

const now = new Date();
/** Day `d` of the month `back` months ago. */
const day = (d: number, back = 0) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, d)).toISOString().slice(0, 10);

test('the budget compares the month, its categories and flows @phone', async ({ page }) => {
  await signUp(page);
  await uploadBank(
    page.request,
    mbankFile([
      [day(1, 2), 'BIEDRONKA 11', '', -300],
      [day(1, 2), 'Wynagrodzenie', 'Firma Przykład', 1000],
      [day(1, 1), 'BIEDRONKA 1234', '', -100],
      [day(1, 1), 'Wynagrodzenie', 'Firma Przykład', 1000],
      [day(1), 'BIEDRONKA 1234', '', -260],
      [day(1), 'BIEDRONKA 77', '', -40],
      [day(1), 'NETFLIX', '', -60],
      [day(1), 'Wynagrodzenie', 'Firma Przykład', 1200],
    ]),
  );
  const b = await (await page.request.get('/api/budget')).json();
  expect(b).toMatchObject({ income: 1200, expenses: 360, saved: 840, usual: 200, usualMonths: 2 });
  expect(b.spending.current).toHaveLength(now.getUTCDate());
  expect(b.spending.current.at(-1)).toBe(360);
  expect(b.spending.previous[0]).toBe(100);
  expect(b.groups.find((g: { name: string }) => g.name === 'Jedzenie')).toMatchObject({
    amount: 300,
    usual: 200,
  });
  expect(b.payees[0]).toMatchObject({ amount: 300, count: 2 });

  await page.goto('/budget');
  await expect(page.getByRole('heading', { name: /^Wydane w/ })).toBeVisible();
  await expect(page.locator('ui-big-number .big')).toHaveText(/^360\szł$/);
  await expect(page.getByText(/^260\szł więcej niż we? \S+ o tej porze$/)).toBeVisible();
  await expect(page.getByText('70% wpływów')).toBeVisible();
  await noSidewaysScroll(page);

  await viewLink(page, 'Wydatki').click();
  const food = page.getByRole('button', { name: /^Jedzenie/ });
  await expect(food).toContainText(/o 100\szł więcej niż zwykle/);
  await expect(food).toContainText('83%');
  await noSidewaysScroll(page);
  await food.click();
  await expect(food).toHaveAttribute('aria-expanded', 'true');
  await expect(page.locator('ui-ring')).toContainText(/300\szł/);
  await expect(page.getByRole('listitem').filter({ hasText: /^Biedronka|^BIEDRONKA/ })).toContainText(
    /300,00\szł/,
  );

  await page.goto('/budget/flow');
  await expect(page).toHaveURL(/\/budget$/);
  await expect(page.getByRole('heading', { name: '840 zł odłożone' })).toBeVisible();
  await expect(page.getByRole('list', { name: 'Na co poszły' })).toContainText(/Odłożone: 840\szł/);
  await noSidewaysScroll(page);
  await page.getByRole('button', { name: 'Poprzedni miesiąc' }).click();
  await expect(page).toHaveURL(/\/budget\?month=/);
  await expect(page.getByRole('heading', { name: '900 zł odłożone' })).toBeVisible();

  // Months side by side are in Reports; without them there is nowhere to go.
  await expect(page.getByRole('link', { name: 'Miesiąc po miesiącu' })).toHaveCount(0);
  await page.request.patch('/api/layout/features', { data: { reports: true } });
  await page.reload();
  await page.getByRole('link', { name: 'Miesiąc po miesiącu' }).click();
  await expect(page).toHaveURL(/\/reports\?view=flow&range=12m$/);
  await expect(
    page.getByRole('slider', { name: 'Wpływy i wydatki w każdym miesiącu ostatnich 12 miesięcy' }),
  ).toBeVisible();
  await page.getByText('Miesiąc po miesiącu', { exact: true }).click();
  await expect(page.getByRole('row', { name: /^Razem/ })).toContainText(/3\s?200,00/);
  await noSidewaysScroll(page);
});

test('the balance forecast takes regular payments and everyday spending', async ({ page }) => {
  await signUp(page);
  const { accountId } = await (
    await uploadBank(page.request, mbankFile([[day(1), 'Sklep', '', -90]]))
  ).json();
  const soon = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  await page.request.post('/api/bills', {
    data: { name: 'Czynsz', kind: 'payment', amount: 1500, cycle: 'monthly', anchor: soon },
  });
  // Without a balance there is one line, not an empty card; the old address still leads here.
  await page.goto('/bills/balance');
  await expect(page).toHaveURL(/\/bills$/);
  await expect(page.getByRole('heading', { name: /Kalendarz płatności/ })).toBeVisible();
  await expect(page.getByText(/Nie znamy salda kont/).getByRole('link')).toHaveAttribute('href', '/accounts');
  await page.request.patch(`/api/bank/accounts/${accountId}`, {
    data: { balance: 1000, balanceDate: day(now.getUTCDate()) },
  });
  const { balance } = await (await page.request.get('/api/bills')).json();
  expect(balance.start).toBe(1000);
  expect(balance.everyday).toBeCloseTo(90 / now.getUTCDate(), 2);
  expect(balance.days).toHaveLength(31);
  expect(balance.days.at(-1).planned).toBe(-500);

  await page.reload();
  await expect(page.getByRole('heading', { name: /^Może zabraknąć/ })).toBeVisible();
  await expect(page.getByRole('slider', { name: 'Prognoza salda na 30 dni' })).toBeVisible();
});

test('the payoff plan compares the orders and an extra amount @phone', async ({ page }) => {
  await signUp(page);
  const loan = (name: string, amount: number, rate: number) =>
    page.request.post('/api/loans', {
      data: {
        name,
        bank: '',
        amount,
        firstDue: day(28, 1),
        months: 60,
        rate,
        kind: 'equal',
        rateType: 'fixed',
      },
    });
  expect((await loan('Samochód', 40_000, 14)).ok()).toBe(true);
  expect((await loan('Pralka', 8_000, 6)).ok()).toBe(true);
  const p = await (await page.request.get('/api/loans/payoff?extra=400')).json();
  expect(p.avalanche.interest).toBeLessThan(p.snowball.interest);
  expect(p.snowball.loans[0].id).toBe(p.loans.find((l: { name: string }) => l.name === 'Pralka').id);

  // The calculator of one loan says that the plan of all is counted another way.
  await page.goto(`/loans/${p.loans[0].id}?view=calculators`);
  await expect(page.getByText(/To tylko obliczenia/)).toBeVisible();
  await page.getByRole('link', { name: 'Zobacz plan spłaty wszystkich' }).click();
  await expect(page).toHaveURL(/\/loans\/plan$/);
  await expect(page.getByText(/Rata spłaconego kredytu przechodzi na następny/)).toBeVisible();

  await page.goto('/loans');
  await viewLink(page, 'Plan spłaty').click();
  await expect(page.getByRole('heading', { name: /^Bez kredytów: / })).toBeVisible();
  await expect(page.getByText(/wcześniej, .+ oszczędności/)).toBeVisible();
  await noSidewaysScroll(page);
  await page.getByRole('button', { name: 'Najmniejszy najpierw' }).click();
  await expect(page).toHaveURL(/order=snowball/);
  await expect(page.locator('ui-table').first().getByRole('row').nth(1)).toContainText('Pralka');
  await page.getByLabel('Dodatkowo co miesiąc').fill('0');
  await expect(page).toHaveURL(/amount=0/);
  await noSidewaysScroll(page);
});
