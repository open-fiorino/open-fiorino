import { expect, type Page } from '@playwright/test';
import { SCREENS, viewAt } from './seed';
import { test } from './seeded';

/** Screens that show what they are about without asking the server. */
const NO_DATA = new Set([
  '/loans/new',
  '/things/new',
  '/accounts/deposits/new',
  '/help',
  '/start',
  '/settings/account',
]);
/** What every screen needs to be drawn at all: who is signed in and which parts are on. */
const SHELL = /\/api\/(auth\/me|layout)$/;

/** Answers GET requests whose address matches `which` with a fault of the server. */
const fail = (page: Page, which: (path: string) => boolean) =>
  page.route('**/api/**', (route) => {
    const path = new URL(route.request().url()).pathname;
    return route.request().method() === 'GET' && which(path)
      ? route.fulfill({ status: 500, json: { message: 'fault' } })
      : route.fallback();
  });

/** Errors the page did not catch; a failed answer itself is not one. */
function uncaught(page: Page): string[] {
  const seen: string[] = [];
  page.on('pageerror', (e) => seen.push(e.message));
  page.on('console', (m) => {
    // The browser's own notice about charts that resize, not an error of the app.
    const benign = /^Failed to load resource|ResizeObserver loop/;
    if (m.type() === 'error' && !benign.test(m.text())) seen.push(m.text());
  });
  return seen;
}

const failure = (page: Page) => page.locator('app-failure');
const again = (page: Page) => failure(page).getByRole('button', { name: 'Spróbuj ponownie' });

for (const view of SCREENS)
  test(`${view} says it failed when its data does not come`, async ({ page, home }) => {
    const errors = uncaught(page);
    await fail(page, (path) => !SHELL.test(path));
    await page.goto(viewAt(view, home.ids));
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForTimeout(5000);
    await expect(page.locator('ui-skeleton')).toHaveCount(0);
    if (!NO_DATA.has(view)) await expect(again(page).first()).toBeVisible();
    expect(errors).toEqual([]);
  });

for (const view of ['/dashboard', '/transactions', '/settings'])
  test(`${view} works when only the household does not come`, async ({ page }) => {
    const errors = uncaught(page);
    await fail(page, (path) => path === '/api/household');
    await page.goto(view);
    await page.waitForLoadState('networkidle');
    await expect(page.locator('ui-skeleton')).toHaveCount(0);
    await expect(failure(page)).toHaveCount(0);
    await expect(page.getByRole('main')).not.toBeEmpty();
    expect(errors).toEqual([]);
  });

test('Household and the preview of a person show the failure', async ({ page, home }) => {
  const errors = uncaught(page);
  for (const [view, url] of [
    ['/household', /^\/api\/household$/],
    [viewAt('/household?preview={person}', home.ids), /\/preview$/],
  ] as const) {
    await fail(page, (path) => url.test(path));
    await page.goto(view);
    await expect(again(page)).toBeVisible();
    await expect(page.locator('ui-skeleton')).toHaveCount(0);
    await page.unrouteAll();
  }
  expect(errors).toEqual([]);
});

test('Try again brings back Budget and Household once the server answers @phone', async ({ page }) => {
  const errors = uncaught(page);
  for (const [view, url, text] of [
    ['/budget', '/api/budget', /^Wydane w/],
    ['/household', '/api/household', /Przedsiębiorstwo .* · \d/],
  ] as const) {
    let down = true;
    await page.route('**/api/**', (route) => {
      const path = new URL(route.request().url()).pathname;
      return down && route.request().method() === 'GET' && path === url
        ? route.fulfill({ status: 500, json: { message: 'fault' } })
        : route.fallback();
    });
    await page.goto(view);
    await expect(again(page).first()).toBeVisible();
    down = false;
    await again(page).first().click();
    await expect(failure(page)).toHaveCount(0);
    await expect(page.getByRole('heading', { name: text })).toBeVisible();
    await page.unrouteAll();
  }
  expect(errors).toEqual([]);
});

test('a failed refresh leaves the rows of Transactions on the screen', async ({ page }) => {
  const errors = uncaught(page);
  await page.goto('/transactions');
  const rows = page.getByRole('main').getByRole('button', { name: 'Szczegóły: NETFLIX' });
  await expect(rows).toBeVisible();
  await fail(page, (path) => path === '/api/bank/transactions');
  await page.getByRole('main').getByLabel('Szukaj transakcji').fill('zzz');
  await expect(failure(page)).toBeVisible();
  await expect(rows).toBeVisible();
  expect(errors).toEqual([]);
});

for (const [view, url] of [
  ['/investments/assets?view=mix', '/api/investments/mix'],
  ['/investments/costs', '/api/investments/costs'],
  ['/investments/results', '/api/investments/series'],
  ['/investments/operations', '/api/investments/operations'],
] as const)
  test(`${view} offers to try again when only its own list fails`, async ({ page }) => {
    const errors = uncaught(page);
    await fail(page, (path) => path === url);
    await page.goto(view);
    await expect(again(page)).toBeVisible();
    await expect(page.locator('ui-skeleton')).toHaveCount(0);
    expect(errors).toEqual([]);
  });
