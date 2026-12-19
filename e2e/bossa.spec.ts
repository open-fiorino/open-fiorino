import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { signUp } from './helpers';

const sample = (name: string) => ({
  name: `${name}.csv`,
  mimeType: 'text/csv',
  buffer: readFileSync(`samples/bossa-${name}-sample.csv`),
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
