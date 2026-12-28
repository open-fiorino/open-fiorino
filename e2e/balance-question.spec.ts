import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { mbankFile, noSidewaysScroll, signUp, uploadBank } from './helpers';

const iso = (d: Date) => d.toISOString().slice(0, 10);
const daysAgo = (n: number) => iso(new Date(Date.now() - n * 86_400_000));
const TODAY = daysAgo(0);
/** An amount as the app writes it, whatever spaces it uses. */
const z = (text: string) => new RegExp(text.replace(/[+]/g, '\\+').replace(/ /g, '\\s'));

const drop = (page: Page) => page.locator('app-source-import input[type=file]').last();
const ask = (page: Page) => page.getByTestId('ask-balance');
type Chart = { dates: string[]; values: number[] };

const FILE: Parameters<typeof mbankFile>[0] = [
  [daysAgo(5), 'LIDL 22', 'Lidl', -120.5],
  [daysAgo(10), 'Czynsz', 'Spółdzielnia Przykład', -900],
  [daysAgo(20), 'Wynagrodzenie', 'Firma Przykład', 5000],
];

async function account(page: Page, name: string) {
  const all = await (await page.request.get('/api/bank/accounts')).json();
  const one = all.find((a: { name: string }) => a.name === name);
  return (await (await page.request.get(`/api/bank/accounts/${one.id}`)).json()) as {
    id: number;
    balance: number | null;
    chart: Chart | null;
  };
}

test('a file without a balance asks for one of a day in the middle and counts the history @phone', async ({
  page,
}) => {
  await signUp(page);
  await page.goto('/import?from=bank');
  await drop(page).setInputFiles(mbankFile(FILE));
  await page.getByRole('button', { name: 'Zapisz 3 nowych' }).click();

  await expect(ask(page).getByRole('heading', { name: 'Saldo konta mBank …0001' })).toBeVisible();
  await expect(ask(page)).toContainText(/Dodano 3\soperacje z pliku mbank\.csv/);
  await expect(ask(page).getByRole('heading', { name: 'Ile było na koncie?' })).toBeVisible();
  const day = ask(page).getByLabel('Na koniec dnia');
  await expect(day).toHaveValue(TODAY);
  await expect(day).toHaveAttribute('min', daysAgo(21));
  await expect(day).toHaveAttribute('max', TODAY);
  await noSidewaysScroll(page);

  await ask(page).getByLabel('Saldo w złotych').fill('4 500,00');
  await day.fill(daysAgo(15));
  const counted = ask(page).getByTestId('counted');
  await expect(counted).toContainText('Przed pierwszą transakcją');
  await expect(counted).toContainText(z('−500,00 zł'));
  await expect(counted).toContainText(z('3 479,50 zł'));
  await ask(page).getByRole('button', { name: 'Zapisz saldo' }).click();
  await expect(page.getByTestId('import-done')).toContainText('Dodane: 3 operacje. Konto: mBank …0001.');

  await page.goto('/accounts');
  await expect(page.getByRole('row', { name: /mBank …0001/ })).toContainText(z('3 479,50 zł'));
  await page.getByRole('link', { name: 'mBank …0001' }).click();
  await expect(page.getByTestId('balance')).toContainText(z('3 479,50 zł'));
  await expect(page.locator('ui-time-chart')).toBeVisible();
  const after = (name: RegExp) => page.getByRole('row', { name }).locator('td').last();
  await expect(after(/Lidl/)).toContainText(z('3 479,50 zł'));
  await expect(after(/Spółdzielnia/)).toContainText(z('3 600,00 zł'));
  await expect(after(/Firma Przykład/)).toContainText(z('4 500,00 zł'));
  await noSidewaysScroll(page);

  const { chart } = await account(page, 'mBank …0001');
  expect(chart!.dates[0]).toBe(daysAgo(21));
  expect(chart!.values[0]).toBe(-500);
  expect(chart!.values[chart!.dates.indexOf(daysAgo(15))]).toBe(4500);
  expect(chart!.values.at(-1)).toBe(3479.5);
});

test('a file with a balance asks nothing; "Zrobię to później" keeps the transactions', async ({ page }) => {
  await signUp(page);
  await page.goto('/import?from=bank');
  await drop(page).setInputFiles(mbankFile([[daysAgo(3), 'LIDL 22', 'Lidl', -20, 980]]));
  await page.getByRole('button', { name: 'Zapisz 1 nowych' }).click();
  await expect(page.getByTestId('import-done')).toBeVisible();
  await expect(ask(page)).toHaveCount(0);

  await page.getByRole('button', { name: 'Importuj inny plik' }).click();
  await drop(page).setInputFiles(mbankFile(FILE, '22 1140 2004 0000 3002 0000 0002', 'b.csv'));
  await page.getByRole('button', { name: 'Zapisz 3 nowych' }).click();
  await ask(page).getByRole('button', { name: 'Zrobię to później' }).click();
  await expect(page.getByTestId('import-done')).toContainText('Konto: mBank …0002.');

  await page.goto('/accounts');
  await expect(page.getByRole('row', { name: /mBank …0001/ })).toContainText(z('980,00 zł'));
  const later = page.getByRole('row', { name: /mBank …0002/ });
  await later.getByRole('button', { name: 'Podaj saldo' }).click();
  // The same form as after the upload.
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByLabel('Na koniec dnia')).toHaveAttribute('min', daysAgo(21));
  await dialog.getByLabel('Saldo w złotych').fill('-10,5');
  await expect(dialog.getByTestId('counted')).toContainText(z('−3 990,00 zł'));
  await page.keyboard.press('Escape');

  await page.getByRole('link', { name: 'mBank …0002' }).click();
  await expect(page.getByTestId('balance')).toContainText('Podaj saldo');
  await expect(page.getByRole('row', { name: /Lidl|Spółdzielnia|Firma/ })).toHaveCount(3);
  await expect(page.locator('ui-time-chart')).toHaveCount(0);
});

test('a file with several accounts asks for each one without a balance', async ({ page }) => {
  await signUp(page);
  const summary = {
    name: 'zestawienie.csv',
    mimeType: 'text/csv',
    buffer: readFileSync('integrations/mbank/examples/summary.csv'),
  };
  expect((await page.request.post('/api/bank/import', { multipart: { file: summary } })).ok()).toBe(true);
  await page.goto('/import?from=bank');
  await drop(page).setInputFiles('integrations/mbank/examples/operations.csv');
  await expect(page.getByText('Konto 1 z 2 w tym pliku')).toBeVisible();
  await page.getByRole('button', { name: /^Zapisz \d+ nowych/ }).click();
  // The first account knows its balance from the other file.
  await expect(page.getByText('Konto 2 z 2 w tym pliku')).toBeVisible();
  await page.getByRole('button', { name: 'Zapisz 1 nowych' }).click();
  await expect(ask(page).getByRole('heading', { name: 'Saldo konta mBank …0002' })).toBeVisible();
  await ask(page).getByLabel('Saldo w złotych').fill('1 000');
  await ask(page).getByRole('button', { name: 'Zapisz saldo' }).click();
  await expect(page.getByTestId('import-done').getByRole('link', { name: 'mBank …0002' })).toBeVisible();
  expect((await account(page, 'mBank …0002')).balance).toBe(1000);
  expect((await account(page, 'mBank …0001')).balance).not.toBeNull();
});

test('an older file moves the start back and undoing it leaves the account right', async ({ page }) => {
  await signUp(page);
  await page.goto('/import?from=bank');
  await drop(page).setInputFiles(mbankFile(FILE));
  await page.getByRole('button', { name: 'Zapisz 3 nowych' }).click();
  await ask(page).getByLabel('Saldo w złotych').fill('4000');
  await ask(page).getByRole('button', { name: 'Zapisz saldo' }).click();
  await expect(page.getByTestId('import-done')).toBeVisible();
  const before = await account(page, 'mBank …0001');
  expect(before.balance).toBe(4000);
  expect(before.chart!.values[0]).toBe(20.5);

  const older = mbankFile([[daysAgo(40), 'Zakupy', 'Sklep', -250]], undefined, 'stary.csv');
  const r = await uploadBank(page.request, older);
  expect((await r.json()).needsBalance).toBe(false);
  const moved = await account(page, 'mBank …0001');
  expect(moved.balance).toBe(4000);
  expect(moved.chart!.dates[0]).toBe(daysAgo(41));
  expect(moved.chart!.values[0]).toBe(270.5);

  await page.goto('/import?from=bank');
  const upload = page.getByRole('row', { name: /stary\.csv/ });
  await upload.getByRole('button', { name: 'Cofnij' }).click();
  await upload.getByRole('button', { name: 'Usuń 1 operacji' }).click();
  await expect(page.getByRole('row', { name: /stary\.csv/ })).toHaveCount(0);
  const back = await account(page, 'mBank …0001');
  expect(back.balance).toBe(4000);
  expect(back.chart).toEqual(before.chart);
});

/** The first read of one account fails, the next ones go through. */
async function failOnce(page: Page) {
  let failed = false;
  await page.route(/\/api\/bank\/accounts\/\d+(\?|$)/, (route) => {
    if (failed || route.request().method() !== 'GET') return route.fallback();
    failed = true;
    return route.fulfill({ status: 500, json: { message: 'fault' } });
  });
}

test('a failed read of the account says so and trying again brings the form back', async ({ page }) => {
  await signUp(page);
  await page.goto('/import?from=bank');
  await drop(page).setInputFiles(mbankFile(FILE));
  await failOnce(page);
  await page.getByRole('button', { name: 'Zapisz 3 nowych' }).click();
  await expect(ask(page).getByRole('alert')).toContainText('Spróbuj ponownie');
  await expect(ask(page).getByRole('button', { name: 'Zapisz saldo' })).toHaveCount(0);
  await ask(page).getByRole('button', { name: 'Spróbuj ponownie' }).click();
  await expect(ask(page).getByLabel('Saldo w złotych')).toBeVisible();
  await expect(ask(page).getByRole('alert')).toHaveCount(0);
  await ask(page).getByRole('button', { name: 'Zrobię to później' }).click();
  await expect(page.getByTestId('import-done')).toBeVisible();

  await page.unrouteAll();
  await failOnce(page);
  await page.goto('/accounts');
  await page
    .getByRole('row', { name: /mBank …0001/ })
    .getByRole('button', { name: 'Podaj saldo' })
    .click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('alert')).toContainText('Spróbuj ponownie');
  await dialog.getByRole('button', { name: 'Spróbuj ponownie' }).click();
  await expect(dialog.getByLabel('Na koniec dnia')).toHaveAttribute('min', daysAgo(21));
});

test('a day outside the history sends nothing and names the allowed days', async ({ page }) => {
  await signUp(page);
  await page.goto('/import?from=bank');
  await drop(page).setInputFiles(mbankFile(FILE));
  await page.getByRole('button', { name: 'Zapisz 3 nowych' }).click();
  const sent: string[] = [];
  page.on('request', (r) => {
    if (r.method() === 'PATCH') sent.push(r.url());
  });
  await ask(page).getByLabel('Saldo w złotych').fill('1000');
  const day = ask(page).getByLabel('Na koniec dnia');
  const save = ask(page).getByRole('button', { name: 'Zapisz saldo' });
  const error = ask(page).locator('ui-field.invalid .error');
  const allowed = /^Wybierz dzień od .+ do dziś \(.+\)\.$/;

  for (const wrong of [daysAgo(30), daysAgo(-3)]) {
    await day.fill(wrong);
    await expect(error).toHaveText(allowed);
    await expect(day).toHaveAttribute('aria-invalid', 'true');
    await save.click();
    await expect(ask(page)).toBeVisible();
    await expect(ask(page).getByTestId('counted')).toHaveCount(0);
  }
  expect(sent).toEqual([]);

  await day.fill(daysAgo(21));
  await expect(error).toHaveCount(0);
  await save.click();
  await expect(page.getByTestId('import-done')).toBeVisible();
  expect(sent).toHaveLength(1);
  expect((await account(page, 'mBank …0001')).balance).toBe(1000 + 5000 - 900 - 120.5);
});
