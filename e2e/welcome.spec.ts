import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { noSidewaysScroll, signUp } from './helpers';

test('a visitor lands on the welcome page and starts a new account @phone', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/witaj$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Odkładacie, inwestujecie, spłacacie.');
  for (const img of await page.locator('main img').all()) {
    await img.scrollIntoViewIfNeeded();
    await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.naturalWidth)).toBeGreaterThan(0);
  }
  await noSidewaysScroll(page);
  await page.getByRole('link', { name: 'Załóż konto' }).first().click();
  await expect(page).toHaveURL(/\/logowanie\?konto=nowe$/);
  await expect(page.getByRole('heading', { name: 'Załóż konto' })).toBeVisible();
  await expect(page.getByLabel('Imię')).toBeVisible();
});

test('the welcome page works from the keyboard', async ({ page }) => {
  await page.goto('/witaj');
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
  await expect(page).toHaveURL(/\/witaj#pytania$/);
  await expect(page.getByRole('heading', { name: 'Pytania' })).toBeInViewport();
  await page.keyboard.press('Tab');
  const question = page.locator('summary', { hasText: 'Czy muszę podać hasło do banku?' });
  await expect(question).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Nie. Pobieracie wyciąg w banku')).toBeVisible();
});

test('with sign-up closed a visitor goes straight to signing in', async ({ page }) => {
  await page.route('**/api/auth/signup', (r) => r.fulfill({ json: { open: false, first: false } }));
  await page.goto('/');
  await expect(page).toHaveURL(/\/logowanie$/);
  await page.goto('/witaj');
  await expect(page).toHaveURL(/\/logowanie$/);
  await expect(page.getByRole('heading', { name: 'Zaloguj się' })).toBeVisible();
});

test('with sign-up closed the sign-in page never offers a new account', async ({ page }) => {
  for (const signup of [
    { open: false, first: true, url: '/logowanie' },
    { open: false, first: false, url: '/logowanie?konto=nowe' },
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
  await page.goto('/witaj');
  await expect(page).toHaveURL(/\/pulpit$/);
  for (const view of ['/inwestycje', '/koperty', '/kredyty', '/ustawienia']) {
    await page.goto(view);
    await page.waitForLoadState('networkidle');
  }
  expect(loaded.filter((p) => p.endsWith(`/${chunk}`) || p.startsWith('/welcome/'))).toEqual([]);
});

test('a link to a section of the welcome page opens at that section', async ({ page }) => {
  await page.goto('/witaj#bezpieczenstwo');
  await expect(page.getByRole('heading', { name: 'Bezpieczeństwo' })).toBeInViewport();
});
