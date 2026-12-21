import { expect, test } from '@playwright/test';
import { noSidewaysScroll, signUp, upload, xtbFile } from './helpers';

test('a click pins the bubble of a chart: larger, with every trade, until it is closed @phone', async ({
  page,
}) => {
  await signUp(page);
  const buys = ['AAA', 'BBB', 'CCC', 'DDD', 'EEE'].map((s): Parameters<typeof xtbFile>[0][number] => [
    'Stock purchase',
    `${s}.PL`,
    '2024-03-04T10:00:00',
    -1000,
    'OPEN BUY 10 @ 100.00',
  ]);
  await upload(page.request, xtbFile(buys));
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
  await page.goto('/investments');
  const chart = page.getByRole('slider', { name: 'Zysk i strata dzień po dniu' });
  await expect(chart).toBeVisible();
  await expect(page.getByText('Kliknij dzień', { exact: false })).toHaveCount(0);
  const bubble = page.locator('app-result-chart ui-readout');
  const box = (await chart.boundingBox())!;
  const at = (share: number) => ({ x: Math.max(6, box.width * share), y: box.height / 2 });

  await chart.hover({ position: at(0) });
  await expect(bubble).toContainText('jeszcze 2');
  const small = (await bubble.boundingBox())!;
  await chart.click({ position: at(0) });
  await expect(bubble.locator('.mark')).toHaveCount(5);
  await page.waitForTimeout(300);
  const large = (await bubble.boundingBox())!;
  expect(large.height).toBeGreaterThan(small.height + 20);
  await noSidewaysScroll(page);

  // It stays when the pointer goes away, and another click takes it to another day.
  const title = await bubble.locator('.title').first().innerText();
  await page.mouse.move(5, 5);
  await page.waitForTimeout(100);
  await expect(bubble.locator('.title').first()).toHaveText(title);
  await chart.click({ position: at(0.6) });
  await expect(bubble.locator('.title').first()).not.toHaveText(title);
  await bubble.getByRole('button', { name: 'Zamknij' }).click();
  await expect(bubble).toHaveCount(0);
  await expect(chart).toBeFocused();

  // The same with the keyboard.
  await chart.press('Home');
  await chart.press('Enter');
  await expect(bubble.getByRole('button', { name: 'Zamknij' })).toBeVisible();
  await expect(bubble.locator('.mark')).toHaveCount(5);
  await chart.press('Escape');
  await expect(bubble).toHaveCount(0);
});
