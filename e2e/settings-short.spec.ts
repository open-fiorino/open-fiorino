import { expect, type Page, test } from '@playwright/test';
import { noSidewaysScroll, signUp } from './helpers';

test('help is found from the settings and from the search @phone', async ({ page }) => {
  await signUp(page);
  await page.goto('/settings');
  await page.locator('main').getByRole('link', { name: 'Pomoc' }).click();
  await expect(page).toHaveURL(/\/help$/);
  await expect(page.getByRole('heading', { name: 'Pomoc', level: 1 })).toBeVisible();
  await noSidewaysScroll(page);

  const more = page.getByRole('navigation', { name: 'Nawigacja' }).getByRole('button', { name: 'Więcej' });
  await page.goto('/dashboard');
  await page.locator('app-shell main').waitFor({ state: 'attached' });
  if (await more.isVisible()) {
    await more.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Szukaj albo zapytaj' }).click();
  } else await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: /Ekran, transakcja/ }).fill('pomoc');
  await page
    .getByRole('option', { name: /^Pomoc/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/help$/);
});

test('an agent gets its key also with the chat off, and old addresses lead there @phone', async ({
  page,
}) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { chat: false } });
  await page.goto('/settings#agent');
  await expect(page).toHaveURL(/\/ask\?view=mcp$/);
  await page.getByLabel('Nazwa tokenu').fill('Program');
  await page.locator('app-agent-access').getByLabel('Hasło').fill('correct-horse');
  await page.getByRole('button', { name: 'Utwórz token' }).click();
  await expect(page.locator('app-agent-access pre')).toContainText('Bearer bilans_');
  const row = page.locator('app-agent-access tbody tr').filter({ hasText: 'Program' });
  await row.getByRole('button', { name: 'Unieważnij' }).click();
  await expect(row).toHaveCount(0);
  await page.goto('/settings#pomoc');
  await expect(page).toHaveURL(/\/help$/);
});

const window = (page: Page, name: RegExp) => page.locator('main').getByRole('button', { name }).click();

test('the account is a list, and each entry opens a window @phone', async ({ page }) => {
  await signUp(page);
  await page.goto('/settings/account');
  for (const [entry, heading, address] of [
    [/^E-mail/, 'E-mail', 'email'],
    [/^Hasło/, 'Hasło', 'password'],
    [/^Dwuetapowe logowanie/, 'Dwuetapowe logowanie', 'two-step'],
    [/^Urządzenia/, 'Urządzenia', 'devices'],
  ] as const) {
    await window(page, entry);
    const dialog = page.getByRole('dialog', { name: heading });
    await expect(dialog).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`open=${address}$`));
    await noSidewaysScroll(page);
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/settings\/account$/);
  }
});
