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
    await page.getByRole('dialog').getByRole('button', { name: 'Szukaj', exact: true }).click();
  } else await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: /Ekran, transakcja/ }).fill('pomoc');
  await page
    .getByRole('option', { name: /^Pomoc/ })
    .first()
    .click();
  await expect(page).toHaveURL(/\/help$/);
});

test('old addresses of the chat and of the agent open the window of the agent, also after signing in @phone', async ({
  page,
  context,
}) => {
  await signUp(page);
  const agent = page.getByRole('dialog', { name: 'Agent AI (MCP)' });
  for (const old of ['/ask', '/ask?view=mcp', '/settings#agent']) {
    await page.goto(old);
    await expect(page, old).toHaveURL(/\/settings\/account\?open=agent$/);
    await expect(agent, old).toBeVisible();
  }
  await page.goto('/settings#pomoc');
  await expect(page).toHaveURL(/\/help$/);

  const { email } = await (await page.request.get('/api/auth/me')).json();
  for (const old of ['/ask', '/ask?view=mcp', '/settings#agent']) {
    await context.clearCookies();
    await page.goto(old);
    await expect(page, old).toHaveURL(/\/sign-in/);
    await page.getByLabel('E-mail').fill(email);
    await page.getByLabel('Hasło').fill('correct-horse');
    await page.getByRole('button', { name: 'Zaloguj się' }).click();
    await expect(page, old).toHaveURL(/\/settings\/account\?open=agent$/);
    await expect(agent, old).toBeVisible();
  }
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
