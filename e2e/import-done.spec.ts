import { expect, type Page, test } from '@playwright/test';
import { mbankFile, noSidewaysScroll, signUp, xtbFile } from './helpers';

const drop = (page: Page) => page.locator('app-source-import input[type=file]').last();
const done = (page: Page) => page.getByTestId('import-done');

test('a bank file ends with one screen: another file, or its account @phone', async ({ page }) => {
  await signUp(page);
  await page.goto('/import');
  const file = mbankFile([
    ['2026-12-05', 'Zakupy', 'Sklep', -10],
    ['2026-12-04', 'Zakupy', 'Sklep', -12],
  ]);
  await drop(page).setInputFiles(file);
  await page.getByRole('button', { name: /^Zapisz 2/ }).click();
  await page.getByRole('button', { name: 'Zrobię to później' }).click();
  await expect(done(page).getByRole('heading', { name: 'Gotowe' })).toBeVisible();
  await expect(done(page)).toContainText('Dodane: 2 operacje. Konto: mBank …0001.');
  // Nothing of the steps and the list of files is left around it.
  await expect(page.getByRole('list', { name: 'Kroki importu' })).toHaveCount(0);
  await expect(page.getByRole('heading', { name: 'Wgrane pliki' })).toHaveCount(0);
  await noSidewaysScroll(page);

  await done(page).getByRole('button', { name: 'Importuj inny plik' }).click();
  await expect(page.getByRole('heading', { name: 'Skąd masz plik?' })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Wgrane pliki' })).toBeVisible();

  await drop(page).setInputFiles(mbankFile([['2026-12-06', 'Zakupy', 'Sklep', -14]], undefined, 'nowy.csv'));
  await page.getByRole('button', { name: /^Zapisz 1/ }).click();
  await page.getByRole('button', { name: 'Zrobię to później' }).click();
  await done(page).getByRole('link', { name: 'Przejdź do rachunku' }).click();
  await expect(page).toHaveURL(/\/accounts\/\d+$/);
});

test('a broker file leads to its account; one that cannot be read is told beside', async ({ page }) => {
  await signUp(page);
  await page.goto('/import');
  const bad = { name: 'zepsuty.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('nic') };
  const good = xtbFile([['Stock purchase', 'AAA.PL', '2024-01-03T10:00:00', -1000, 'OPEN BUY 10 @ 100']]);
  await page.getByRole('button', { name: /^XTB/ }).click();
  await expect(page.getByRole('region', { name: /xStation/ })).toBeVisible();
  await drop(page).setInputFiles([bad, good]);
  const review = page.getByTestId('broker-review');
  await review.getByRole('button', { name: /^Zwykły rachunek/ }).click();
  await review.getByRole('button', { name: /^Zapisz/ }).click();
  await expect(done(page)).toContainText('Dodane: 1 operacja.');
  await expect(done(page)).toContainText('zepsuty.xlsx');
  await done(page).getByRole('link', { name: 'Przejdź do rachunku' }).click();
  await expect(page).toHaveURL(/\/investments\?account=\d+/);
});

test('a file that cannot be read at all leaves the person on the step with the reason', async ({ page }) => {
  await signUp(page);
  await page.goto('/import');
  await page.getByRole('button', { name: /^XTB/ }).click();
  await expect(page.getByRole('region', { name: /xStation/ })).toBeVisible();
  const bad = { name: 'zepsuty.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('nic') };
  await drop(page).setInputFiles(bad);
  await expect(page.getByText('zepsuty.xlsx')).toBeVisible();
  await expect(done(page)).toHaveCount(0);
  await expect(page.getByRole('list', { name: 'Kroki importu' })).toBeVisible();
});
