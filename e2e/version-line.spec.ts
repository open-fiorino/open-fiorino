import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { noSidewaysScroll, signUp } from './helpers';

const { version } = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string };

test('the last line of a screen says the version, and links to the site once there is one @phone', async ({
  page,
}) => {
  await signUp(page);
  const line = page.locator('app-version-line');
  await page.route('**/api/project', (r) => r.fulfill({ json: { version, homepage: null } }));
  // A short screen has it at the bottom of the window, a long one after everything else.
  for (const path of ['/household', '/settings', '/dashboard']) {
    await page.goto(path);
    await expect(line).toHaveText(`OpenFiorino @ ${version}`);
    await expect(line.getByRole('link')).toHaveCount(0);
    // The screen may still grow with what the server answers.
    await expect(async () => {
      await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
      const [box, dock] = await Promise.all([line.boundingBox(), page.locator('nav.dock').boundingBox()]);
      const window = page.viewportSize()!.height;
      // On a phone it stands above the menu, not behind it.
      expect(box!.y + box!.height, path).toBeLessThanOrEqual(dock?.y ?? window);
      expect(box!.y + box!.height, path).toBeGreaterThan(window - 140);
    }).toPass({ timeout: 8000 });
    await noSidewaysScroll(page);
  }

  await page.unroute('**/api/project');
  await page.route('**/api/project', (r) =>
    r.fulfill({ json: { version: '1.2.3', homepage: 'https://www.example.com/pl' } }),
  );
  await page.goto('/settings');
  const link = line.getByRole('link', { name: 'example.com @ 1.2.3' });
  await expect(link).toHaveAttribute('href', 'https://www.example.com/pl');
});

test('the version is told only to people signed in, and the old screen is gone', async ({
  page,
  playwright,
  baseURL,
}) => {
  const stranger = await playwright.request.newContext({ baseURL });
  expect((await stranger.get('/api/project')).status()).toBe(401);
  await signUp(page);
  expect(await (await page.request.get('/api/project')).json()).toMatchObject({ version });
  expect((await page.request.get('/api/feedback')).status()).toBe(404);
  await page.goto('/dashboard');
  await expect(page.getByRole('link', { name: 'Pomysły i błędy' })).toHaveCount(0);
});
