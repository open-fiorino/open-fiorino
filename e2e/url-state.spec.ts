import { expect, type Page, test } from '@playwright/test';
import { mbankFile, noSidewaysScroll, signUp, uploadBank } from './helpers';

const ROWS: Parameters<typeof mbankFile>[0] = [
  ['2026-12-18', 'BIEDRONKA 1234', '', -412.3],
  ['2026-12-12', 'Kino Przykład', '', -64],
  ['2026-12-01', 'Wynagrodzenie', 'Firma Przykład', 7200],
  ['2026-11-20', 'BIEDRONKA 1234', '', -620],
  ['2026-11-01', 'Wynagrodzenie', 'Firma Przykład', 7000],
];

async function start(page: Page) {
  await signUp(page);
  expect((await uploadBank(page.request, mbankFile(ROWS))).ok()).toBe(true);
}

const historyLength = (page: Page) => page.evaluate(() => history.length);

test('a refresh keeps the transaction filters and the search words @phone', async ({ page }) => {
  await start(page);
  await page.goto('/transactions');
  await expect(page.getByRole('row', { name: /Wynagrodzenie/ })).toHaveCount(2);

  await page.getByRole('button', { name: /Zaawansowane filtry/ }).click();
  await page.getByLabel('Od', { exact: true }).fill('2026-12-01');
  await page.getByLabel('Rodzaj').selectOption({ label: 'Wydatki' });
  await page.getByLabel('Szukaj transakcji').fill('biedronka');
  await expect(page).toHaveURL(/from=2026-12-01/);
  await expect(page).toHaveURL(/q=biedronka/);
  await expect(page.getByRole('row', { name: /BIEDRONKA/ })).toHaveCount(1);

  await page.reload();
  await expect(page.getByLabel('Szukaj transakcji')).toHaveValue('biedronka');
  await expect(page.getByLabel('Od', { exact: true })).toHaveValue('2026-12-01');
  await expect(page.getByLabel('Rodzaj')).toHaveValue('expense');
  await expect(page.getByRole('row', { name: /BIEDRONKA/ })).toHaveCount(1);

  await page.getByRole('button', { name: 'Wyczyść filtry' }).first().click();
  await expect(page).not.toHaveURL(/from=|kind=/);
  await page.goBack();
  await expect(page.getByLabel('Od', { exact: true })).toHaveValue('2026-12-01');
  await expect(page.getByRole('row', { name: /BIEDRONKA/ })).toHaveCount(1);
});

test('typing a phrase adds at most one history entry', async ({ page }) => {
  await start(page);
  await page.goto('/transactions');
  await expect(page.getByRole('row', { name: /Wynagrodzenie/ })).toHaveCount(2);
  const before = await historyLength(page);

  await page.getByLabel('Szukaj transakcji').pressSequentially('wynagrodzenie', { delay: 300 });
  await expect(page).toHaveURL(/q=wynagrodzenie/);
  await expect(page.getByRole('row', { name: /BIEDRONKA/ })).toHaveCount(0);
  expect((await historyLength(page)) - before).toBeLessThanOrEqual(1);
  await expect(page.getByLabel('Szukaj transakcji')).toHaveValue('wynagrodzenie');
});

for (const [name, path] of [
  ['Koperty', '/envelopes'],
  ['50/30/20', '/savings/50-30-20'],
] as const) {
  test(`back returns to the previous month on ${name}`, async ({ page }) => {
    await start(page);
    await page.goto(`${path}?month=2026-12`);
    const picker = page.getByRole('group', { name: 'Wybierz miesiąc' });
    await expect(picker).toContainText('grudzień 2026');

    await picker.getByRole('button', { name: 'Poprzedni miesiąc' }).click();
    await expect(picker).toContainText('listopad 2026');
    await expect(page).toHaveURL(/month=2026-11/);
    await picker.getByRole('button', { name: 'Poprzedni miesiąc' }).click();
    await expect(picker).toContainText('październik 2026');

    await page.goBack();
    await expect(picker).toContainText('listopad 2026');
    await page.goBack();
    await expect(picker).toContainText('grudzień 2026');
    await page.goForward();
    await expect(picker).toContainText('listopad 2026');

    await page.reload();
    await expect(picker).toContainText('listopad 2026');
  });
}

test('back to filters opens the filter panel again', async ({ page }) => {
  await start(page);
  await page.goto('/transactions?kind=expense');
  await expect(page.getByLabel('Rodzaj')).toHaveValue('expense');
  await page.getByRole('button', { name: 'Wyczyść filtry' }).first().click();
  await expect(page).not.toHaveURL(/kind=/);
  await page.getByRole('button', { name: /Zaawansowane filtry/ }).click();
  await expect(page.getByLabel('Rodzaj')).toBeHidden();

  await page.goBack();
  await expect(page.getByLabel('Rodzaj')).toHaveValue('expense');
});

test('the name of the month opens a year of months, by mouse and by keyboard @phone', async ({ page }) => {
  await signUp(page);
  await page.goto('/envelopes?month=2026-12');
  const name = page.getByRole('button', { name: 'grudzień 2026' });
  await name.click();
  const panel = page.getByRole('dialog', { name: 'Wybierz miesiąc' });
  await expect(panel.getByRole('button', { name: 'grudzień 2026' })).toBeFocused();
  await expect(panel.getByRole('button', { name: 'grudzień 2026' })).toHaveAttribute('aria-pressed', 'true');
  await noSidewaysScroll(page);
  await panel.getByRole('button', { name: 'Poprzedni rok' }).click();
  await panel.getByRole('button', { name: 'maj 2025' }).click();
  await expect(page).toHaveURL(/month=2025-05/);
  await expect(panel).toBeHidden();

  // Past December the arrows go on in the next year; Escape changes nothing.
  await page.goto('/envelopes?month=2026-12');
  await page.getByRole('button', { name: 'grudzień 2026' }).press('Enter');
  await expect(panel.getByRole('button', { name: 'grudzień 2026' })).toBeFocused();
  await page.keyboard.press('ArrowRight');
  await expect(panel.getByRole('button', { name: 'styczeń 2027' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
  await expect(page).toHaveURL(/month=2026-12/);
  await page.getByRole('button', { name: 'grudzień 2026' }).click();
  await panel.getByRole('button', { name: 'Bieżący miesiąc' }).click();
  await expect(page).not.toHaveURL(/month=2026-11/);
});
