import { expect, test } from '@playwright/test';
import { signUp } from './helpers';

test('an unknown address, a missing thing, no access and no connection each say what happened @phone', async ({
  page,
}) => {
  await signUp(page);
  await page.goto('/nowhere/at-all');
  await expect(page).toHaveURL(/\/not-found$/);
  await expect(page.getByRole('heading', { name: 'Nie ma takiej strony', level: 1 })).toBeVisible();
  await expect(page.locator('ui-scene path').first()).toBeVisible();

  await page.goto('/loans/999999');
  await expect(page.getByRole('alert')).toContainText('Nie ma takiego kredytu.');

  await page.route('**/api/loans', (r) => r.fulfill({ status: 403, json: { message: 'x' } }));
  await page.goto('/loans');
  await expect(page.getByRole('alert')).toContainText('Nie masz tu dostępu');

  await page.unroute('**/api/loans');
  await page.route('**/api/loans', (r) => r.fulfill({ status: 500, body: 'relation "loans"' }));
  await page.goto('/loans');
  await expect(page.getByRole('alert')).toContainText('Dane są bezpieczne.');

  await page.unroute('**/api/loans');
  await page.route('**/api/loans', (r) => r.abort());
  await page.goto('/loans');
  await expect(page.getByRole('alert')).toContainText('Brak połączenia');
  await page.unroute('**/api/loans');
  await page.getByRole('button', { name: 'Spróbuj ponownie' }).click();
  await expect(page.getByText('Zobacz, ile zostało do spłaty')).toBeVisible();
});

test('empty screens have a picture, and the start of the app asks with one @phone', async ({ page }) => {
  await signUp(page);
  for (const path of [
    '/transactions',
    '/envelopes',
    '/savings/jars',
    '/bills',
    '/investments',
    '/loans',
    '/businesses',
    '/household',
    '/start',
  ]) {
    await page.goto(path);
    const lines = page.locator('ui-scene path').first();
    await expect(lines, path).toBeAttached();
    expect(await page.locator('main ui-scene').first().boundingBox(), path).toMatchObject({
      width: expect.any(Number),
    });
  }
});

test('the welcome page draws its pictures as they come into view @phone', async ({ page }) => {
  await page.goto('/welcome');
  const picture = page.locator('ui-picture canvas').last();
  await picture.scrollIntoViewIfNeeded();
  await expect
    .poll(() =>
      picture.evaluate((c: HTMLCanvasElement) => {
        const { data } = c.getContext('2d')!.getImageData(0, 0, c.width, c.height);
        return data.some((v, i) => i % 4 === 3 && v > 0);
      }),
    )
    .toBe(true);
});

test('a picture on an empty card takes the colour of its pillar, navy outside them', async ({ page }) => {
  await signUp(page);
  await page.request.post('/api/bank/accounts', { data: { name: 'Konto' } });
  await page.goto('/dashboard');
  const color = (heading: string) =>
    page
      .locator('ui-empty', { has: page.getByRole('heading', { name: heading }) })
      .locator('ui-scene')
      .evaluate((e) => getComputedStyle(e).color);
  expect(await color('Załóż koperty')).toBe('rgb(0, 122, 179)');
  expect(await color('Wgraj historię rachunku od maklera')).toBe('rgb(83, 58, 253)');
  expect(await color('Dodaj kredyt')).toBe('rgb(194, 27, 176)');
  await page.goto('/household');
  await expect(page.locator('ui-scene').first()).toHaveCSS('color', 'rgb(43, 58, 85)');
});
