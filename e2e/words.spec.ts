import { expect } from '@playwright/test';
import { VIEWS } from './seed';
import { test as onSeeded } from './seeded';

onSeeded('no screen has a description under its title', async ({ page, open }) => {
  onSeeded.setTimeout(120_000);
  const found: string[] = [];
  for (const view of VIEWS) {
    await open(view);
    for (const text of await page.locator('app-header .under > p').allInnerTexts())
      if (!text.startsWith('Stan na ')) found.push(`${view}: ${text}`);
  }
  expect(found).toEqual([]);
});

onSeeded('the day of the data shows only when prices are older than today', async ({ page, open }) => {
  const day = (p: { holdings: { priceDate: string; priceSource: string }[] }, d: string) => ({
    ...p,
    holdings: p.holdings.map((h) => ({ ...h, priceDate: d, priceSource: 'market' })),
  });
  for (const [ago, count] of [
    [0, 0],
    [3, 1],
  ] as const) {
    const d = new Date(Date.now() - ago * 86_400_000).toISOString().slice(0, 10);
    await page.route('**/api/investments/portfolio*', async (route) => {
      const r = await route.fetch();
      await route.fulfill({ response: r, json: day(await r.json(), d) });
    });
    await open('/investments');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByText(/^Stan na \d/)).toHaveCount(count);
  }
});
