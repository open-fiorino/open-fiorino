import { expect, type Page, test } from '@playwright/test';
import { signUp } from './helpers';

/** Animations of the logo, running or still to start. */
const running = (page: Page) =>
  page.evaluate(
    () =>
      document
        .getAnimations()
        .filter((a) => ((a.effect as KeyframeEffect).target as Element | null)?.closest('ui-logo')).length,
  );
const seen = (page: Page) =>
  page
    .locator('ui-logo')
    .first()
    .locator('path')
    .evaluateAll((all) => all.filter((p) => getComputedStyle(p).visibility === 'visible').length);

test('the logo draws itself once after the page loads and holds nothing up @phone', async ({ page }) => {
  const errors: string[] = [];
  // A visitor is told 401 by the check for a session.
  page.on('console', (m) => m.type() === 'error' && !/401/.test(m.text()) && errors.push(m.text()));
  await page.goto('/sign-in');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const logo = page.locator('ui-logo').first();
  const place = await logo.boundingBox();
  await expect.poll(() => running(page)).toBeGreaterThan(0);
  expect(await seen(page)).toBeLessThan(56);
  await expect.poll(() => running(page)).toBe(0);
  expect(await seen(page)).toBe(56);
  expect(await logo.boundingBox()).toEqual(place);

  // Another screen shows it finished, and opening the app anew draws it again.
  await signUp(page);
  await page.evaluate(() => {
    history.pushState(null, '', '/dashboard');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page).toHaveURL(/dashboard/);
  // On a phone the menu with the logo is folded away, so the logo is only in the page.
  await expect(page.getByRole('heading', { level: 1, name: /Dzień dobry/ })).toBeVisible();
  await expect(page.locator('ui-logo')).toHaveCount(1);
  expect(await running(page)).toBe(0);
  expect(await seen(page)).toBe(56);
  await page.goto('/sign-in');
  await expect.poll(() => running(page)).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('with less motion the logo is there at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/sign-in');
  await expect(page.locator('ui-logo')).toBeVisible();
  expect(await running(page)).toBe(0);
  expect(await seen(page)).toBe(56);
});

test('after signing in the menu has the finished logo, whose link has a name', async ({ page }) => {
  await page.goto('/sign-in');
  await expect.poll(() => running(page)).toBe(0);
  await signUp(page);
  await page.goto('/dashboard');
  await expect(page.getByRole('link', { name: /^OpenFiorino/ }).locator('ui-logo')).toBeVisible();
  await page.getByRole('link', { name: 'Budżet', exact: true }).first().click();
  await expect(page).toHaveURL(/budget/);
  await expect.poll(() => running(page)).toBe(0);
});

test('icons of the browser tab and of the phone are there, with their types', async ({ page, request }) => {
  await page.goto('/sign-in');
  const links = await page
    .locator('head link')
    .evaluateAll((all) =>
      all
        .filter((l) => /icon|manifest/.test((l as HTMLLinkElement).rel))
        .map((l) => (l as HTMLLinkElement).href),
    );
  expect(links).toHaveLength(4);
  const types: Record<string, string> = {
    svg: 'image/svg+xml',
    png: 'image/png',
    webmanifest: 'application/manifest+json',
  };
  const check = async (url: string) => {
    const r = await request.get(url);
    expect(r.status(), url).toBe(200);
    expect(r.headers()['content-type'], url).toContain(types[url.split('.').at(-1)!]);
    return r;
  };
  for (const url of links) await check(url);
  const manifest = await (await check('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({ name: 'OpenFiorino', short_name: 'OpenFiorino' });
  for (const icon of manifest.icons) await check(`/${icon.src}`);
  // Nothing of the old ring is left.
  expect(await (await request.get('/favicon.svg')).text()).not.toContain('linearGradient');
});
