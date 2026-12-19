import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { noSidewaysScroll, signUp } from './helpers';

const sample = (name: string) => ({
  name: `${name}.csv`,
  mimeType: 'text/csv',
  buffer: readFileSync(`integrations/bossa/examples/${name}.csv`),
});

const send = async (page: Page, name: string) => {
  const r = await page.request.post('/api/imports/broker', { multipart: { file: sample(name) } });
  expect(r.ok()).toBe(true);
  return r.json();
};

const totals = async (page: Page) => {
  const { items } = await (await page.request.get('/api/investments/operations?pageSize=100')).json();
  const sums: Record<string, number> = {};
  for (const o of items) sums[o.type] = Math.round(((sums[o.type] ?? 0) + o.amount) * 100) / 100;
  return { rows: items.length, sums };
};

const EXPECTED = {
  rows: 9,
  sums: { deposit: 2000, buy: -1520.3, fee: -10, interest: 41.6, dividend: 20, sell: 1000 },
};

for (const order of [
  ['securities', 'financial'],
  ['financial', 'securities'],
]) {
  test(`both Bossa histories give each trade once, ${order[0]} first`, async ({ page }) => {
    await signUp(page);
    await send(page, order[0]);
    const second = await send(page, order[1]);
    expect(second.warnings).toEqual([]);
    expect(await totals(page)).toEqual(EXPECTED);
    for (const name of order) expect(await send(page, name)).toMatchObject({ rowsNew: 0 });
    expect(await totals(page)).toEqual(EXPECTED);
  });
}

test('redeemed bonds leave the assets and keep their interest', async ({ page }) => {
  await signUp(page);
  await send(page, 'financial');
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
  const { holdings } = await (await page.request.get('/api/investments/portfolio')).json();
  const by = (symbol: string) => holdings.find((h: { symbol: string }) => h.symbol === symbol);
  expect(by('ABC0626.PL')).toMatchObject({ quantity: 0, income: 41.6 });
  expect(by('FOREST.PL')).toMatchObject({ quantity: 10, income: 15 });
  expect(holdings).toHaveLength(2);
  await page.goto('/investments/assets');
  await expect(page.getByRole('row', { name: /FOREST/ })).toBeVisible();
});

test('the value stands against the money paid in, income and costs have their screens @phone', async ({
  page,
}) => {
  await signUp(page);
  await send(page, 'securities');
  const settled = () =>
    expect
      .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
      .toBe(false);
  await settled();
  const series = async () => (await page.request.get('/api/investments/series')).json();
  // Trades alone do not say what was paid in, so no line pretends to know.
  expect(await series()).toMatchObject({ paid: null, cash: null, unpaid: ['Bossa (DM BOŚ)'] });
  await page.goto('/investments?view=value');
  await expect(page.getByText(/Nie widać tu wpłat/)).toBeVisible();

  await send(page, 'financial');
  await settled();
  const s = await series();
  expect(s.unpaid).toEqual([]);
  expect(s.flows).toEqual([{ date: '2026-03-01', amount: 2000 }]);
  expect(s.paid.at(-1)).toBe(2000);
  // Everything that came in and went out: 2000 - 1520.30 - 10 + 41.60 + 20 + 1000.
  expect(s.cash.at(-1)).toBe(1531.3);
  await page.reload();
  await expect(page.getByText('Wpłacone pieniądze').first()).toBeVisible();
  await expect(page.getByText(/Nie widać tu wpłat/)).toBeHidden();

  await page.goto('/investments/operations');
  await expect(page.getByRole('button', { name: 'Wykup: ABC0626' })).toBeVisible();

  const year = await (await page.request.get('/api/investments/income/year')).json();
  expect(year).toMatchObject({ dividend: 20, interest: 41.6, tax: 0, net: 61.6 });
  await page.goto('/investments/income');
  await page.getByRole('button', { name: 'Odsetki', exact: true }).click();
  await expect(page.getByRole('button', { name: 'ABC0626' })).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'FOREST' })).toHaveCount(0);

  const costs = await (await page.request.get('/api/investments/costs')).json();
  expect(costs).toMatchObject({ cost: 10, commission: 10, other: 0, tax: 0, trades: 2, turnover: 1520.3 });
  await page.goto('/investments/costs');
  await expect(page.getByRole('heading', { name: /10,00\szł kosztów/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /ABC0626/ })).toContainText('5,00');
  await noSidewaysScroll(page);
});
