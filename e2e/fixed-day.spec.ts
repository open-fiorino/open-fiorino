import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test } from '@playwright/test';
import { chosenDay, FIXED_DAY } from './fixed-day';
import { signUp } from './helpers';

const day = process.env['E2E_DAY'] ?? FIXED_DAY;

test('the server, its database, the browser and the tests live on one day @phone', async ({ page }) => {
  expect(new Date().toISOString().slice(0, 10)).toBe(day);
  await signUp(page);
  await page.goto('/dashboard');
  const seen = await page.evaluate(() => [new Date().toISOString(), new Date(Date.now()).toISOString()]);
  expect(seen.map((at) => at.slice(0, 10))).toEqual([day, day]);
  const r = await page.request.get('/api/account/export');
  expect(r.ok()).toBe(true);
  const file = (await r.json()) as { exportedAt: string; user: { createdAt: string } };
  expect(file.exportedAt.slice(0, 10), 'the server').toBe(day);
  expect(file.user.createdAt.slice(0, 10), 'its database').toBe(day);
  expect(r.headers()['content-disposition']).toContain(`openfiorino-${day}.json`);
});

test('the hours go on', async ({ page }) => {
  const before = Date.now();
  await page.waitForTimeout(1100);
  expect(Date.now() - before).toBeGreaterThanOrEqual(1000);
  const [a, b] = [await page.evaluate(() => Date.now()), await page.evaluate(() => Date.now())];
  expect(b).toBeGreaterThanOrEqual(a);
  expect(Math.abs(a - Date.now())).toBeLessThan(60_000);
});

test('another day is a real day as YYYY-MM-DD, or any day of the next four years', () => {
  expect(chosenDay(undefined)).toBe(FIXED_DAY);
  expect(chosenDay('2028-02-29')).toBe('2028-02-29');
  for (const wrong of ['2027-02-29', '2026-13-01', '31.12.2026', 'tomorrow'])
    expect(() => chosenDay(wrong), wrong).toThrow(/E2E_DAY/);
  const now = Date.parse('2026-12-29T12:00:00Z');
  for (let i = 0; i < 50; i++) {
    const any = chosenDay('any', now);
    expect(any >= '2026-12-29' && any <= '2030-12-29', any).toBe(true);
  }
});

test('the app as people run it has none of it', () => {
  const files = (dir: string): string[] =>
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((f) => f.isFile() && /\.(m?js|html)$/.test(f.name))
      .map((f) => join(f.parentPath, f.name));
  const built = [...files('apps/api/dist'), ...files('apps/web/dist')];
  expect(built.length).toBeGreaterThan(10);
  for (const file of built)
    expect(readFileSync(file, 'utf8'), file).not.toMatch(/E2E_DAY|E2E_CLOCK|shiftClock/);
});
