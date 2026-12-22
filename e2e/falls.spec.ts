import { expect, type Page, test } from '@playwright/test';
import { drops, growth } from '../apps/api/src/badges/moments-investing';
import { falls } from '../apps/web/src/app/features/investments/falls';
import { growthLine } from '../apps/web/src/app/features/investments/returns';
import { noSidewaysScroll, signUp, upload, xtbFile } from './helpers';

/** Prices of the test server swing between 60 and 140 with a period of two years. */
async function ready(page: Page) {
  await signUp(page);
  const first = xtbFile([
    ['Deposit', null, '2020-01-02T08:00:00', 5000, 'Blik'],
    ['Stock purchase', 'AAA.PL', '2020-01-02T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
    ['Stock purchase', 'AAA.PL', '2022-06-01T10:00:00', -1300, 'OPEN BUY 10 @ 130.00'],
    ['Stock sell', 'AAA.PL', '2024-09-02T10:00:00', 450, 'CLOSE BUY 5 @ 90.00'],
  ]);
  expect((await upload(page.request, first)).ok()).toBe(true);
  const second = xtbFile(
    [['Stock purchase', 'BBB.PL', '2026-01-05T10:00:00', -500, 'OPEN BUY 5 @ 100']],
    '1000002',
  );
  expect((await upload(page.request, second)).ok()).toBe(true);
  await expect
    .poll(async () => {
      const p = await (await page.request.get('/api/investments/portfolio')).json();
      return !p.syncing && p.inflation !== null;
    })
    .toBe(true);
}
const series = async (page: Page, query = '') =>
  (await page.request.get(`/api/investments/series${query}`)).json();
const lowest = <T extends { depth: number }>(list: T[]) => list.toSorted((a, b) => b.depth - a.depth)[0]!;
const said = (x: number) => `${(x * 100).toFixed(1).replace('.', ',')}%`;

test('the card tells the deepest fall, how long it took and where the portfolio is today @phone', async ({
  page,
}) => {
  await ready(page);
  await page.goto('/investments/results');
  const card = page.getByTestId('falls');
  await expect(card.getByRole('heading', { name: 'Największy spadek' })).toBeVisible();
  const s = await series(page);
  const all = falls(s.dates, growthLine(s));
  const deepest = lowest(all);
  expect(deepest.depth).toBeGreaterThan(0.5);
  await expect(card).toContainText(said(deepest.depth));
  const chart = card.getByRole('slider', { name: 'Odległość od szczytu dzień po dniu' });
  await expect(chart).toBeVisible();
  // The table under the chart has the same falls.
  await expect(card.getByRole('row')).toHaveCount(1 + Math.min(5, all.filter((f) => f.depth >= 0.01).length));
  await expect(card.getByRole('row').nth(1)).toContainText(said(deepest.depth));
  await noSidewaysScroll(page);

  await card.getByLabel('Po inflacji').check();
  const real = await series(page, '?real=1');
  const after = lowest(falls(real.dates, growthLine(real)));
  expect(after.depth).toBeGreaterThan(deepest.depth);
  await expect(card.getByRole('row').nth(1)).toContainText(said(after.depth));
  await expect(card).toContainText('szczytu wyników po inflacji');
  await card.getByLabel('Po inflacji').uncheck();
  await expect(card.getByRole('row').nth(1)).toContainText(said(deepest.depth));

  const { accounts } = await (await page.request.get('/api/investments/portfolio')).json();
  const id = accounts.find((a: { name: string }) => a.name.endsWith('2'))?.id ?? accounts[1].id;
  const one = await series(page, `?account=${id}`);
  await page.goto(`/investments/results?account=${id}`);
  await expect(card.getByRole('row').nth(1)).toContainText(
    said(lowest(falls(one.dates, growthLine(one))).depth),
  );
});

test('the card and the moments see the same falls', async ({ page }) => {
  await ready(page);
  const s = await series(page);
  const line = growthLine(s);
  const deep = falls(s.dates, line).filter((f) => f.depth >= 0.2);
  expect(deep.length).toBeGreaterThan(1);
  const seen = drops(s.dates.map((date: string, i: number) => ({ date, index: line[i] })));
  expect(seen.map((d) => d.back)).toEqual(deep.map((f) => f.back));
  seen.forEach((d, i) => {
    expect(d.from > deep[i]!.peak && d.from <= deep[i]!.bottom).toBe(true);
  });
  // Their own line comes from the same days, so the ends of the falls are the same too.
  const days = s.dates.map((date: string, i: number) => ({
    date,
    value: s.value[i],
    pnl: s.value[i] - s.cost[i] + s.realized[i] + s.income[i],
    stated: s.stated[i],
  }));
  expect(drops(growth(days)).map((d) => d.back)).toEqual(deep.map((f) => f.back));
});
