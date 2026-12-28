import { expect, test } from '@playwright/test';
import { signUp } from './helpers';

test('an old Polish address leads to the same screen, also after signing in', async ({ page, context }) => {
  await signUp(page);
  await page.goto('/inwestycje/aktywa?widok=mapa');
  await expect(page).toHaveURL(/\/investments\/assets\?view=map$/);
  await page.goto('/budzet/wydatki');
  await expect(page).toHaveURL(/\/budget\/spending$/);
  for (const old of ['/transakcje/konta', '/transactions/accounts']) {
    await page.goto(old);
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(page.getByRole('heading', { name: 'Konta', level: 1 })).toBeVisible();
  }

  await page.goto('/podatki?rok=2024');
  await expect(page).toHaveURL(/\/tax\?year=2024$/);
  await page.goto('/tax/pit-38?year=2024');
  await expect(page).toHaveURL(/\/tax\?year=2024$/);
  await page.goto('/tax?limits=2027');
  await expect(page).toHaveURL(/\/investments\/accounts\?limits=2027$/);

  await context.clearCookies();
  await page.goto('/kredyty');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Floans$/);
});
