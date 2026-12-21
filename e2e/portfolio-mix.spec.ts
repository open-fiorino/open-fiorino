import { expect, type Page, test } from '@playwright/test';
import { noSidewaysScroll, signUp, upload, xtbFile } from './helpers';

/** The fake price source: every symbol swings the same way; a dot means euro, `.WA` zloty. */
const fakeClose = (date: string) =>
  100 + 40 * Math.sin(((Date.parse(date) - Date.parse('2015-01-01')) / 86_400_000 / 730) * 2 * Math.PI);

const HISTORY: Parameters<typeof xtbFile>[0] = [
  ['Deposit', null, '2024-01-02T08:00:00', 20000, 'Blik'],
  ['Stock purchase', 'AAA.PL', '2024-01-02T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
  ['Stock purchase', 'ETFW.PL', '2024-01-02T10:00:00', -3000, 'OPEN BUY 30 @ 100.00'],
  ['Dividend', 'AAA.PL', '2024-06-14T10:00:00', 50, 'AAA.PL PLN 5.0000/ SHR'],
  ['Withholding Tax', 'AAA.PL', '2024-06-14T10:00:00', -9.5, 'AAA.PL PLN WHT 19%'],
  ['Dividend', 'AAA.PL', '2025-06-13T10:00:00', 60, 'AAA.PL PLN 6.0000/ SHR'],
  ['Withholding Tax', 'AAA.PL', '2025-06-13T10:00:00', -11.4, 'AAA.PL PLN WHT 19%'],
];

async function settled(page: Page) {
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
}

test('shares add up to 100% and a fund without a region shows as unknown', async ({ page }) => {
  await signUp(page);
  expect((await upload(page.request, xtbFile(HISTORY))).ok()).toBe(true);
  await settled(page);

  let mix = await (await page.request.get('/api/investments/mix')).json();
  const sum = (rows: { share: number }[]) => Math.round(rows.reduce((s, r) => s + r.share, 0) * 1000);
  expect(sum(mix.classes)).toBe(1000);
  expect(sum(mix.currencies)).toBe(1000);
  expect(sum(mix.regions)).toBe(1000);
  expect(mix.classes.map((c: { key: string }) => c.key)).toEqual(['stock', 'fund', 'bond', 'cash']);
  expect(mix.cash[0].amount).toBeCloseTo(20000 - 4000 + 50 - 9.5 + 60 - 11.4, 2);
  expect(mix.regions.map((r: { key: string }) => r.key)).toContain('unknown');
  expect(mix.regions.map((r: { key: string }) => r.key)).toContain('pl');

  const fund = mix.instruments.find((i: { symbol: string }) => i.symbol === 'ETFW.PL');
  expect(fund.assetClass).toBe('fund');
  expect(fund.region).toBeNull();

  expect(
    (
      await page.request.put('/api/investments/plan', { data: { stock: 50, fund: 30, bond: 0, cash: 10 } })
    ).status(),
  ).toBe(400);
  expect(
    (
      await page.request.put('/api/investments/plan', { data: { stock: 10, fund: 30, bond: 0, cash: 60 } })
    ).status(),
  ).toBe(204);
  mix = await (await page.request.get('/api/investments/mix')).json();
  const cash = mix.classes.find((c: { key: string }) => c.key === 'cash');
  expect(cash.target).toBe(60);
  expect(cash.deviation).toBeCloseTo(cash.share * 100 - 60, 1);

  await page.goto('/investments/mix?wrapper=regular');
  await expect(page).toHaveURL(/\/investments\/assets\?wrapper=regular&view=mix$/);
  const regions = page.getByRole('list', { name: 'Regiony' });
  await expect(regions.getByText('nieznany')).toBeVisible();
  await expect(page.getByRole('list', { name: 'Skład portfela' }).getByText('Gotówka')).toBeVisible();
  await noSidewaysScroll(page);

  await page.getByRole('button', { name: 'Klasy i regiony' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Spółka lub fundusz').selectOption({ label: 'ETFW.WA (test)' });
  await dialog.getByLabel('Region').selectOption({ label: 'Cały świat' });
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(dialog).toBeHidden();
  await expect(regions.getByText('nieznany')).toBeHidden();
  await expect(regions.getByText('Cały świat')).toBeVisible();
});

test('passive income month by month and every payout with its tax @phone', async ({ page }) => {
  await signUp(page);
  expect((await upload(page.request, xtbFile(HISTORY))).ok()).toBe(true);
  await settled(page);

  const year = await (await page.request.get('/api/investments/income/year')).json();
  expect(year.year).toBe(2025);
  expect(year.years).toEqual([2025, 2024]);
  expect(year.months[5]).toEqual({ dividend: 60, interest: 0, tax: 11.4 });
  expect(year.net).toBeCloseTo(48.6, 2);
  const list = await (await page.request.get('/api/investments/income?from=2024-01-01&to=2024-12-31')).json();
  expect(list.total).toBe(1);
  expect(list.items[0]).toMatchObject({
    symbol: 'AAA.PL',
    kind: 'dividend',
    gross: 50,
    tax: 9.5,
    rate: 0.19,
  });

  // The address from before interest joined the dividends.
  await page.goto('/investments/dividends');
  await expect(page).toHaveURL(/\/investments\/income/);
  const card = page
    .locator('ui-card')
    .filter({ has: page.getByRole('heading', { name: /^Dochód pasywny/, level: 2 }) });
  await expect(card.getByText(/19,0%/).filter({ visible: true }).first()).toBeVisible();
  await card.getByRole('button', { name: '2024' }).click();
  await expect(page).toHaveURL(/year=2024/);
  await expect(
    card
      .getByText(/9,50\szł/)
      .filter({ visible: true })
      .first(),
  ).toBeVisible();
  await noSidewaysScroll(page);
});

test('a portfolio of the market fund alone follows the market line', async ({ page }) => {
  await signUp(page);
  const day = '2024-03-04';
  const price = Math.round(fakeClose(day) * 100) / 100;
  const amount = Math.round(10 * price * 4 * 100) / 100;
  expect(
    (
      await upload(
        page.request,
        xtbFile([
          ['Deposit', null, `${day}T08:00:00`, 10000, 'Blik'],
          ['Stock purchase', 'VWCE.DE', `${day}T10:00:00`, -amount, `OPEN BUY 10 @ ${price.toFixed(2)}`],
        ]),
      )
    ).ok(),
  ).toBe(true);
  await settled(page);
  const s = await (await page.request.get('/api/investments/series')).json();
  expect(s.market.symbol).toBe('VWCE.DE');
  expect(s.market.values).toHaveLength(s.dates.length);
  s.dates.forEach((_: string, i: number) => {
    const portfolio = s.value[i] - s.cost[i] + s.realized[i] + s.income[i];
    expect(s.market.values[i]).toBeCloseTo(portfolio, 0);
  });

  const real = await (await page.request.get('/api/investments/series?real=1')).json();
  expect(real.market).toBeNull();
});

test('the market fund can be changed and set back', async ({ page }) => {
  await signUp(page);
  expect((await upload(page.request, xtbFile(HISTORY))).ok()).toBe(true);
  await settled(page);
  await page.goto('/investments');
  await page.getByRole('button', { name: 'Opcje wykresu' }).click();
  await page.getByLabel('Porównaj z rynkiem').check();
  await expect(page.getByText(/Rynek: VWCE\.DE/).first()).toBeVisible();
  await page.getByRole('button', { name: 'Zmień fundusz rynku' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Symbol w Yahoo Finance').fill('IWDA.AS');
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(dialog).toBeHidden();
  await expect(page.getByText(/Rynek: IWDA\.AS/).first()).toBeVisible();
  await settled(page);
  expect((await (await page.request.get('/api/investments/series')).json()).market.values).not.toBeNull();

  expect(
    (await page.request.put('/api/investments/benchmark', { data: { priceSymbol: null } })).status(),
  ).toBe(204);
  expect((await (await page.request.get('/api/investments/mix')).json()).benchmark.symbol).toBe('VWCE.DE');
});
