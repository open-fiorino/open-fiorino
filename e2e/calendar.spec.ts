import { expect, type Page, test } from '@playwright/test';
import { noSidewaysScroll, signUp, upload, xtbFile } from './helpers';

const day = (page: Page, name: RegExp | string) =>
  page.getByRole('dialog', { name: 'Wybierz datę' }).getByRole('button', { name });
const opener = (page: Page, field: string) =>
  page.locator('ui-field', { has: page.getByLabel(field, { exact: true }) }).getByRole('button');

test('a filter by days: pick, walk by keyboard, clear @phone', async ({ page }) => {
  await signUp(page);
  // One row keeps the filters on screen once the last filter is cleared.
  const cash = await page.request.post('/api/bank/transactions', {
    data: { date: '2026-11-02', amount: -20, description: 'Kawa' },
  });
  expect(cash.ok()).toBe(true);
  await page.goto('/transactions?from=2026-12-05');
  await expect(page.locator('.page.waiting')).toHaveCount(0);
  const filters = page.getByRole('button', { name: /^Filtry/ });
  if (await filters.isVisible()) await filters.click();
  const from = page.getByLabel('Od', { exact: true });
  await expect(page.locator('ui-field .shown').first()).toHaveText(/^5\sgru\s2026$/);

  await opener(page, 'Od').click();
  await expect(day(page, 'sobota, 5 grudnia 2026')).toBeFocused();
  await expect(day(page, 'sobota, 5 grudnia 2026')).toHaveAttribute('aria-pressed', 'true');
  await noSidewaysScroll(page);
  await day(page, 'Poprzedni miesiąc').click();
  await day(page, 'poniedziałek, 30 listopada 2026').click();
  await expect(from).toHaveValue('2026-11-30');
  await expect(page).toHaveURL(/from=2026-11-30/);
  await expect(page.getByRole('dialog', { name: 'Wybierz datę' })).toBeHidden();
  await expect(opener(page, 'Od')).toBeFocused();

  // Past the end of a month the arrows go on; Home and End go to the ends of a week.
  await page.keyboard.press('Enter');
  await expect(day(page, /^poniedziałek, 30 listopada/)).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(day(page, 'wtorek, 1 grudnia 2026')).toBeFocused();
  await page.keyboard.press('Home');
  await page.keyboard.press('End');
  await page.keyboard.press('PageDown');
  await page.keyboard.press('PageUp');
  await page.keyboard.press('ArrowDown');
  await expect(day(page, /13 grudnia 2026/)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(from).toHaveValue('2026-12-13');

  // The name of the month opens its year.
  await opener(page, 'Od').click();
  await day(page, 'grudzień 2026').click();
  await day(page, 'Poprzedni rok').click();
  await day(page, 'luty 2025').click();
  await expect(day(page, /13 lutego 2025/)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(from).toHaveValue('2026-12-13');

  await opener(page, 'Od').click();
  await day(page, 'Wyczyść').click();
  await expect(from).toHaveValue('');
  await expect(page).not.toHaveURL(/from=/);
});

test('in a window: days after the limit cannot be picked, typing works, Escape leaves the window open', async ({
  page,
}) => {
  await signUp(page);
  await upload(page.request, xtbFile([['Deposit', null, '2024-01-02T08:00:00', 5000, 'Blik']]));
  await page.goto('/investments/operations');
  await page.getByRole('button', { name: 'Dodaj transakcję' }).first().click();
  const form = page.getByRole('dialog', { name: 'Dodaj transakcję' });
  const date = form.getByLabel('Data');
  await date.click();
  // The keys that open the browser's own calendar open ours.
  await page.keyboard.press('Space');
  await expect(day(page, 'Dzisiaj')).toBeVisible();
  await expect(day(page, 'Wyczyść')).toHaveCount(0);
  const later = page.locator('ui-calendar [data-value]:focus');
  await expect(later).toBeVisible();
  await page.keyboard.press('PageDown');
  await expect(later).toHaveAttribute('aria-disabled', 'true');
  await page.keyboard.press('Enter');
  await expect(day(page, 'Dzisiaj')).toBeVisible();
  await expect(date).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(day(page, 'Dzisiaj')).toBeHidden();
  await expect(form).toBeVisible();

  await date.focus();
  await page.keyboard.type('05052024');
  await expect(date).toHaveValue('2024-05-05');
  await form.getByLabel('Data').blur();
  await expect(form.locator('.shown').first()).toHaveText(/^5\smaj\s2024$/);
});

test('a finger anywhere on the field opens our calendar; a goal picks a month @phone', async ({ page }) => {
  await signUp(page);
  await page.goto('/savings/jars');
  await page.getByRole('button', { name: 'Nowa skarbonka' }).first().click();
  const due = page.getByLabel('Termin');
  const field = page.locator('ui-field', { has: due });
  const year = new Date().getFullYear() + 1;
  if (await page.evaluate(() => matchMedia('(pointer: coarse)').matches)) {
    const box = (await due.boundingBox())!;
    await page.touchscreen.tap(box.x + 30, box.y + box.height / 2);
  } else await field.getByRole('button').click();
  const panel = page.getByRole('dialog', { name: 'Wybierz miesiąc' });
  await panel.getByRole('button', { name: 'Następny rok' }).click();
  await panel.getByRole('button', { name: `maj ${year}` }).click();
  await expect(due).toHaveValue(`${year}-05`);
  await expect(field.locator('.shown')).toHaveText(`maj ${year}`);
});
