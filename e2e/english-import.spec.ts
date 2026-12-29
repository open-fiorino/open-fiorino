import { expect, type Page, test } from '@playwright/test';
import { mbankFile, signUp, xtbFile } from './helpers';
import { polishIn } from './languages';

/** Every view of Import in English, the way a person walks through it: nothing Polish but their own files. */

test.use({ extraHTTPHeaders: { 'X-Language': 'en' } });

const DATA = [
  'historia.xlsx',
  'other-broker.csv',
  'Dzień;Co;Ile PLN',
  'Wpłata',
  'Wypłata',
  'AAA.PL',
  'Zakupy',
  'Sklep',
];
const drop = (page: Page) => page.locator('app-source-import input[type=file]').last();

async function polishOn(page: Page, where: string, found: string[]) {
  await page.waitForLoadState('networkidle');
  const text = await page.evaluate(() => document.body.innerText);
  found.push(...polishIn(text, DATA).map((w) => `${where}: ${w}`));
}

test('every view of Import reads in English', async ({ page }) => {
  await signUp(page);
  expect((await page.request.patch('/api/auth/me', { data: { language: 'en' } })).ok()).toBe(true);
  const found: string[] = [];

  await page.goto('/import');
  await expect(page.getByRole('heading', { name: 'Where is the file from?' })).toBeVisible();
  await polishOn(page, 'sources', found);

  await page.goto('/import?source=mail');
  await expect(page.getByRole('button', { name: 'All banks and brokers' })).toBeVisible();
  await polishOn(page, 'mailbox', found);

  await page.goto('/import?source=connect');
  await expect(page.getByRole('button', { name: 'All banks and brokers' })).toBeVisible();
  await polishOn(page, 'connect', found);

  await page.goto('/import?source=other');
  await expect(page.locator('app-file-steps')).toBeVisible();
  await polishOn(page, 'other file', found);

  await page.goto('/import');
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: 'other-broker.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Dzień;Co;Ile PLN\n2024-01-02;Wpłata;500\n2024-02-01;Wypłata;-100\n'),
    });
  await expect(page.getByRole('heading', { name: 'What file is this?' })).toBeVisible();
  await polishOn(page, 'unknown file', found);
  await page.getByRole('button', { name: 'History from a broker' }).click();
  await expect(page.getByLabel('Date column')).toBeVisible();
  await polishOn(page, 'by columns', found);

  await page.goto('/import');
  await page.getByRole('button', { name: /^XTB/ }).click();
  await expect(page.getByRole('region', { name: /xStation/ })).toBeVisible();
  await drop(page).setInputFiles(
    xtbFile([['Stock purchase', 'AAA.PL', '2024-01-03T10:00:00', -1000, 'OPEN BUY 10 @ 100']]),
  );
  const review = page.getByTestId('broker-review');
  await expect(review).toBeVisible();
  await polishOn(page, 'review', found);
  await review.getByRole('button', { name: /^Regular account/ }).click();
  await review.getByRole('button', { name: /^Save/ }).click();
  await expect(page.getByTestId('import-done').getByRole('heading', { name: 'Done' })).toBeVisible();
  await polishOn(page, 'done', found);

  await page.goto('/import');
  await drop(page).setInputFiles(mbankFile([['2026-12-05', 'Zakupy', 'Sklep', -10]]));
  await expect(page.getByRole('button', { name: 'Save 1 new' })).toBeVisible();
  await polishOn(page, 'bank review', found);
  await page.getByRole('button', { name: 'Save 1 new' }).click();
  await page.getByRole('button', { name: "I'll do it later" }).click();
  await expect(page.getByTestId('import-done').getByRole('heading', { name: 'Done' })).toBeVisible();
  await polishOn(page, 'bank done', found);

  expect(found).toEqual([]);
});
