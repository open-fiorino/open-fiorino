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

test('the crest and the streaks draw themselves as they come into view @phone', async ({ page }) => {
  await signUp(page);
  await page.goto('/crest');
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
  for (const [path, color] of [
    ['/dashboard', 'rgb(0, 122, 179)'],
    ['/investments', 'rgb(83, 58, 253)'],
    ['/loans', 'rgb(194, 27, 176)'],
  ] as const) {
    await page.goto(path);
    await expect(page.locator('ui-empty ui-scene').first(), path).toHaveCSS('color', color);
  }
  await page.goto('/household');
  await expect(page.locator('ui-scene').first()).toHaveCSS('color', 'rgb(43, 58, 85)');
});
