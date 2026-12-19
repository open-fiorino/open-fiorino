import { expect, test } from '@playwright/test';
import { signUp } from './helpers';

test('an old Polish address leads to the same screen, also after signing in', async ({ page, context }) => {
  await signUp(page);
  await page.goto('/inwestycje/aktywa?widok=mapa');
  await expect(page).toHaveURL(/\/investments\/assets\?view=map$/);
  await page.goto('/budzet/wydatki');
  await expect(page).toHaveURL(/\/budget\/spending$/);

  await page.goto('/podatki?rok=2024');
  await expect(page).toHaveURL(/\/tax\/pit-38\?year=2024$/);

  await context.clearCookies();
  await page.goto('/kredyty');
  await expect(page).toHaveURL(/\/sign-in\?next=%2Floans$/);
});
