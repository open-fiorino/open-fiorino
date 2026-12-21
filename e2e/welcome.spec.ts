import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { noSidewaysScroll, signUp } from './helpers';

test('a visitor lands on the welcome page and starts a new account @phone', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/welcome$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Odkładacie, inwestujecie, spłacacie.');
  for (const img of await page.locator('main img').all()) {
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBeGreaterThan(0);
  }
  await noSidewaysScroll(page);
  await page.getByRole('link', { name: 'Załóż konto' }).first().click();
  await expect(page).toHaveURL(/\/sign-in\?account=new$/);
  await expect(page.getByRole('heading', { name: 'Załóż konto' })).toBeVisible();
  await expect(page.getByLabel('Imię')).toBeVisible();
});

test('the welcome page works from the keyboard', async ({ page }) => {
  await page.goto('/welcome');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.keyboard.press('Tab');
  await expect(page.getByRole('link', { name: 'Przejdź do treści' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.locator('main')).toBeFocused();
  await page
    .getByRole('navigation', { name: 'Na tej stronie' })
    .getByRole('link', { name: 'Pytania' })
    .focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/welcome#questions$/);
  await expect(page.getByRole('heading', { name: 'Pytania' })).toBeInViewport();
  await page.keyboard.press('Tab');
  const question = page.locator('summary', { hasText: 'Czy muszę podać hasło do banku?' });
  await expect(question).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Nie. Pobieracie wyciąg w banku')).toBeVisible();
});

test('with sign-up closed a visitor goes straight to signing in', async ({ page }) => {
  await page.route('**/api/auth/signup', (r) =>
    r.fulfill({ json: { open: false, first: false, methods: [{ name: 'password' }] } }),
  );
  await page.goto('/');
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.goto('/welcome');
  await expect(page).toHaveURL(/\/sign-in$/);
  await expect(page.getByRole('heading', { name: 'Zaloguj się' })).toBeVisible();
});

test('with sign-up closed the sign-in page never offers a new account', async ({ page }) => {
  for (const signup of [
    { open: false, first: true, url: '/sign-in' },
    { open: false, first: false, url: '/sign-in?account=new' },
  ]) {
    await page.route('**/api/auth/signup', (r) =>
      r.fulfill({ json: { open: signup.open, first: signup.first } }),
    );
    await page.goto(signup.url);
    await expect(page.getByRole('heading', { name: 'Zaloguj się' })).toBeVisible();
    await expect(page.getByLabel('Imię')).toHaveCount(0);
    await page.unroute('**/api/auth/signup');
  }
});

test('a signed-in user skips the welcome page and never loads its code', async ({ page }) => {
  const dist = 'apps/web/dist/web/browser';
  const chunk = readdirSync(dist).find(
    (f) => f.endsWith('.js') && readFileSync(`${dist}/${f}`, 'utf8').includes('app-welcome-page'),
  );
  expect(chunk).toBeTruthy();
  const loaded: string[] = [];
  page.on('request', (r) => loaded.push(new URL(r.url()).pathname));
  await signUp(page);
  await page.goto('/welcome');
  await expect(page).toHaveURL(/\/dashboard$/);
  for (const view of ['/investments', '/envelopes', '/loans', '/settings']) {
    await page.goto(view);
    await page.waitForLoadState('networkidle');
  }
  expect(loaded.filter((p) => p.endsWith(`/${chunk}`) || p.startsWith('/pictures/'))).toEqual([]);
});

test('a link to a section of the welcome page opens at that section', async ({ page }) => {
  await page.goto('/welcome#security');
  await expect(page.getByRole('heading', { name: 'Bezpieczeństwo' })).toBeInViewport();
});
