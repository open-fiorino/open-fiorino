import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { joinHousehold, mbankFile, signUp, uploadBank } from './helpers';
import { seedIds } from './seed';

/** A home made after the update starts with its accounts only; envelopes are one box at the start. */

const month = new Date().toISOString().slice(0, 7);
const menu = (page: Page) =>
  page
    .getByRole('navigation', { name: 'Główna nawigacja' })
    .locator('section[data-pillar="saving"] .line a:not(.head)');
const budget = async (r: APIRequestContext) =>
  ((await (await r.get('/api/layout')).json()) as { saving: { budget: string } }).saving.budget;
const box = (page: Page) => page.getByRole('checkbox', { name: /Planuj też budżet w kopertach/ });

const step = (page: Page) => page.locator('.steps li[aria-current="step"]').first();

async function start(page: Page) {
  await page.goto('/start');
  await expect(page.getByRole('heading', { name: 'Czym się zajmiecie?' })).toBeVisible();
}

test('a new home skips the start and has accounts only, without envelopes @phone', async ({ page }) => {
  await signUp(page, 'none');
  await start(page);
  await page.getByRole('link', { name: 'Pomiń' }).last().click();
  await expect(page).toHaveURL(/\/dashboard/);
  expect(await budget(page.request)).toBe('none');
  await expect(page.locator('a[href^="/envelopes"]')).toHaveCount(0);
  await expect(page.getByText(/koperta|koperty/i)).toHaveCount(0);

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.goto('/accounts');
  await expect(menu(page)).toHaveText(['Konta', 'Ustawienia']);
});

test('the first import of a new home shows its accounts and their sum on the dashboard', async ({ page }) => {
  await signUp(page, 'none');
  const file = mbankFile([
    [`${month}-02`, 'Kino Luna bilety', '', -42.5, 1957.5],
    [`${month}-01`, 'Wynagrodzenie', 'Firma Przykład', 2000, 2000],
  ]);
  expect((await uploadBank(page.request, file)).ok()).toBe(true);
  await page.goto('/dashboard');
  const card = page.getByTestId('budget');
  await expect(card.getByRole('heading', { name: 'Na kontach' })).toBeVisible();
  await expect(card.getByTestId('accounts-sum').locator('.big')).toHaveText(/1\s958\szł/);
  await expect(card.getByRole('listitem')).toHaveCount(1);
  await expect(page.getByText('Do wydania')).toHaveCount(0);
});

test('choosing Saving and ticking the box starts the home with envelopes', async ({ page }) => {
  await signUp(page, 'none');
  await start(page);
  await expect(box(page)).toHaveCount(0);
  await page.getByRole('button', { name: /Oszczędzanie/ }).click();
  await expect(box(page)).not.toBeChecked();
  await box(page).check();
  await page.getByRole('button', { name: 'Dalej' }).click();
  await expect(step(page)).toHaveText('2. Pierwszy import');
  expect(await budget(page.request)).toBe('envelopes');
  await page.goto('/accounts');
  await expect(menu(page)).toContainText(['Koperty']);
});

test('saving chosen without the box keeps the home without a budget', async ({ page }) => {
  await signUp(page, 'none');
  await start(page);
  await page.getByRole('button', { name: /Oszczędzanie/ }).click();
  await expect(box(page)).toBeVisible();
  await page.getByRole('button', { name: 'Dalej' }).click();
  await expect(step(page)).toHaveText('2. Pierwszy import');
  expect(await budget(page.request)).toBe('none');
});

test('a person who joins a home sees no box and keeps the way of the home', async ({ page, browser }) => {
  await signUp(page, 'none');
  const { householdId } = await (await page.request.get('/api/auth/me')).json();
  const joining = await browser.newPage();
  await signUp(joining, 'envelopes');
  await joinHousehold(joining, householdId, 'owner');
  await start(joining);
  await joining.getByRole('button', { name: /Oszczędzanie/ }).click();
  await expect(joining.getByRole('button', { name: /Oszczędzanie/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(box(joining)).toHaveCount(0);
  await joining.getByRole('button', { name: 'Dalej' }).click();
  await expect(step(joining)).toHaveText('2. Pierwszy import');
  expect(await budget(joining.request)).toBe('none');
  expect(await budget(page.request)).toBe('none');
  await joining.close();
});

test('the home with sample data still opens with envelopes', async ({ page }) => {
  await seedIds(page);
  expect(await budget(page.request)).toBe('envelopes');
  await page.goto('/accounts');
  await expect(menu(page)).toContainText(['Koperty']);
  await page.goto('/envelopes');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(/Koperty/);
});
