import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { headerAction, mbankFile, noSidewaysScroll, signUp, uploadBank } from './helpers';

const OTHER_ACCOUNT = '22 1140 2004 0000 3002 0000 0002';

const DECEMBER: Parameters<typeof mbankFile>[0] = [
  ['2026-12-12', 'PAYPAL *MODELARZ', '', -64.99],
  ['2026-12-10', 'Czynsz grudzień', 'Spółdzielnia Przykład', -900],
  ['2026-12-05', 'ZABKA Z1234 WARSZAWA', '', -12.5],
  ['2026-12-05', 'ZABKA Z1234 WARSZAWA', '', -12.5],
  ['2026-12-03', 'PAYPAL *MODELARZ', '', -20],
  ['2026-12-01', 'Wynagrodzenie', 'Firma Przykład', 5000],
];

test('upload a statement, set a category for similar ones, all by keyboard @phone', async ({ page }) => {
  await signUp(page);
  await page.goto('/import?from=bank');
  await page.locator('app-source-import input[type=file]').setInputFiles(mbankFile(DECEMBER));
  await expect(page.getByText(/mBank …0001.*6\soperacji, nowych 6/)).toBeVisible();
  await noSidewaysScroll(page);
  await page.getByRole('button', { name: 'Zapisz 6 nowych' }).click();
  await page.getByRole('button', { name: 'Zrobię to później' }).click();
  await expect(page.getByText(/Dodane: 6\soperacji\./)).toBeVisible();
  await page.getByRole('link', { name: 'Przejdź do rachunku' }).click();

  await expect(page.getByRole('heading', { name: 'mBank …0001', level: 1 })).toBeVisible();
  await expect(page.getByRole('row', { name: /ZABKA/ }).first()).toContainText('Jedzenie');
  await noSidewaysScroll(page);

  const search = page.getByLabel('Szukaj transakcji');
  await search.focus();
  await page.keyboard.type('modelarz');
  await expect(page.getByRole('row', { name: /PAYPAL/ })).toHaveCount(2);
  const first = page.getByRole('button', { name: /^Szczegóły: PAYPAL/ }).first();
  await first.focus();
  await page.keyboard.press('Enter');

  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Kategoria').selectOption({ label: 'Rozrywka i podróże' });
  await dialog.getByRole('checkbox', { name: /Zawsze tak dla podobnych/ }).focus();
  await page.keyboard.press('Space');
  await expect(dialog.getByLabel('Słowo z opisu')).toHaveValue('paypal modelarz');
  await dialog.getByLabel('Słowo z opisu').press('Enter');
  await expect(page.getByText('Zapisane. Reguła zmieniła też 1 transakcję.')).toBeVisible();
  await expect(
    page.getByRole('row', { name: /PAYPAL/ }).filter({ hasText: 'Rozrywka i podróże' }),
  ).toHaveCount(2);

  expect(
    (
      await uploadBank(
        page.request,
        mbankFile([['2026-12-20', 'PAYPAL *MODELARZ', '', -30]], undefined, 'b.csv'),
      )
    ).ok(),
  ).toBe(true);
  await page.reload();
  await page.getByLabel('Szukaj transakcji').fill('modelarz');
  await expect(
    page.getByRole('row', { name: /PAYPAL/ }).filter({ hasText: 'Rozrywka i podróże' }),
  ).toHaveCount(3);
  await noSidewaysScroll(page);
});

test('the same file twice adds nothing, two identical payments of one day both stay', async ({ page }) => {
  await signUp(page);
  const first = await (await uploadBank(page.request, mbankFile(DECEMBER))).json();
  expect(first).toMatchObject({ rowsNew: 6, rowsDup: 0 });
  const again = await (await uploadBank(page.request, mbankFile(DECEMBER))).json();
  expect(again).toMatchObject({ rowsNew: 0, rowsDup: 6, accountId: first.accountId });

  const zabka = await (await page.request.get('/api/bank/transactions?q=zabka')).json();
  expect(zabka.total).toBe(2);

  const overlap = mbankFile([
    ['2026-12-14', 'Apteka Przykład', '', -30],
    ['2026-12-05', 'ZABKA Z1234 WARSZAWA', '', -12.5],
  ]);
  const preview = await (
    await page.request.post('/api/bank/preview', { multipart: { file: overlap } })
  ).json();
  expect(preview).toMatchObject({ count: 2, duplicates: 1, accountId: first.accountId });
  expect((await (await uploadBank(page.request, overlap)).json()).rowsNew).toBe(1);
  expect((await (await page.request.get('/api/bank/transactions')).json()).total).toBe(7);
});

test('a pair of own transfers is not counted as spending', async ({ page }) => {
  await signUp(page);
  await uploadBank(
    page.request,
    mbankFile([
      ['2026-12-02', 'Przelew na oszczędności', '', -500],
      ['2026-12-01', 'Sklep Przykład', '', -100],
    ]),
  );
  const result = await (
    await uploadBank(
      page.request,
      mbankFile([['2026-12-03', 'Przelew z konta', '', 500]], OTHER_ACCOUNT, 'b.csv'),
    )
  ).json();
  expect(result.transfers).toBe(2);
  const totals = async () => (await page.request.get('/api/bank/transactions/totals')).json();
  expect(await totals()).toMatchObject({ expenses: 100, income: 0, count: 2, transfers: 1 });

  await page.goto('/transactions');
  await expect(page.getByText('Przelewy między Twoimi kontami (1) nie liczą się')).toBeVisible();
  await expect(page.getByRole('row', { name: /Przelew na oszczędności/ })).toContainText(
    'Na konto: mBank …0002',
  );
  await expect(page.getByRole('row', { name: /Przelew z konta/ })).toHaveCount(0);

  await page.getByRole('button', { name: /zmień kategorię: Przelew na oszczędności/ }).click();
  await page.getByLabel('Kategoria lub konto docelowe').selectOption('Bez kategorii');
  await page.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByText('Zapisane.')).toBeVisible();
  expect(await totals()).toMatchObject({ expenses: 600, income: 500, count: 3, transfers: 0 });
});

test('an unknown CSV is read after pointing at its columns', async ({ page }) => {
  await signUp(page);
  await page.goto('/import?from=bank');
  const csv = 'Dzień;Ile;Co\n05.12.2026;-45,10;Kino Przykład\n06.12.2026;120,00;Zwrot od Oli\n';
  await page
    .locator('app-source-import input[type=file]')
    .setInputFiles({ name: 'inny.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await page.getByRole('button', { name: 'Wyciąg z banku' }).click();
  await expect(page.locator('main').getByText('Nie rozpoznaję układu pliku inny.csv')).toBeVisible();
  await page.getByLabel('Kolumna z datą').selectOption({ label: 'Kolumna 1: Dzień' });
  await page.getByLabel('Kolumna z kwotą').selectOption({ label: 'Kolumna 2: Ile' });
  await page.getByLabel('Kolumna z opisem').selectOption({ label: 'Kolumna 3: Co' });
  await page.getByLabel('Format daty').selectOption('DMY');
  await page.getByRole('button', { name: 'Pokaż podgląd' }).click();
  await expect(page.getByText(/Inny bank.*2\soperacje/)).toBeVisible();
  await page.getByLabel('Nazwa nowego konta').fill('Konto w innym banku');
  await page.getByRole('button', { name: 'Zapisz 2 nowych' }).click();
  await page.getByRole('button', { name: 'Zrobię to później' }).click();
  await expect(page.getByText(/Dodane: 2\soperacje\./)).toBeVisible();
  await expect(page.getByText('Konto: Konto w innym banku.')).toBeVisible();
});

test('cash spending by hand and a balance typed in for a day', async ({ page }) => {
  await signUp(page);
  await uploadBank(page.request, mbankFile([['2026-12-01', 'Sklep Przykład', '', -100]]));
  await page.goto('/transactions');
  await page.getByRole('button', { name: 'Dodaj transakcję' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Kwota').fill('25');
  await dialog.getByLabel('Opis').fill('Lody');
  await dialog.getByRole('button', { name: 'Dodaj' }).click();
  await expect(page.getByText('Transakcja dodana.')).toBeVisible();
  await expect(page.getByRole('row', { name: /Lody/ })).toContainText('Gotówka');
  await expect(page.getByRole('row', { name: /Lody/ })).toContainText('−25,00');

  await page.goto('/accounts');
  await page.getByRole('link', { name: 'mBank …0001' }).click();
  await (await headerAction(page, 'Zmień saldo')).click();
  await page.getByRole('dialog').getByLabel('Saldo w złotych').fill('1000');
  await page.getByRole('dialog').getByLabel('Na koniec dnia').fill('2026-11-30');
  await page.getByRole('button', { name: 'Zapisz saldo' }).click();
  await expect(page.getByTestId('balance')).toContainText('900,00');
});

const PKO = `"Data operacji","Data waluty","Typ transakcji","Kwota","Waluta","Saldo po transakcji","Opis transakcji","",""
"2026-12-01","2026-12-01","Płatność kartą","-45.90","PLN","+4104.10","Lokalizacja: Adres: Sklep Przykład Miasto: Warszawa Kraj: POLSKA","",""
"2026-12-10","2026-12-10","Przelew na rachunek","+5000.00","PLN","+9104.10","Nazwa nadawcy: Firma Przykład","Tytuł: Wynagrodzenie","",""
`;

test('a file without an account number goes to the same account the second time', async ({ page }) => {
  await signUp(page);
  await page.goto('/import?from=bank');
  const file = { name: 'pko.csv', mimeType: 'text/csv', buffer: Buffer.from(PKO) };
  const drop = page.locator('app-source-import input[type=file]');
  await drop.setInputFiles(file);
  const account = page.getByLabel('Konto', { exact: true });
  await expect(account.locator('option:checked')).toHaveText('Nowe konto…');
  await page.getByRole('button', { name: 'Zapisz 2 nowych' }).click();
  await expect(page.getByText(/Dodane: 2\soperacje\./)).toBeVisible();

  await page.getByRole('button', { name: 'Importuj inny plik' }).click();
  await drop.setInputFiles(file);
  await expect(account.locator('option:checked')).toHaveText('PKO BP');
  await expect(page.getByRole('button', { name: 'Wszystko już jest' })).toBeDisabled();
  await account.selectOption({ label: 'Nowe konto…' });
  await expect(page.getByRole('button', { name: 'Zapisz 2 nowych' })).toBeEnabled();
  await account.selectOption({ label: 'PKO BP' });
  await expect(page.getByRole('button', { name: 'Wszystko już jest' })).toBeDisabled();

  const again = await (await page.request.post('/api/bank/import', { multipart: { file } })).json();
  expect(again).toMatchObject({ rowsNew: 0, rowsDup: 2 });
  expect((await (await page.request.get('/api/bank/accounts')).json()).length).toBe(1);
});

test('an own transfer stops counting as one when its partner is gone', async ({ page }) => {
  await signUp(page);
  await uploadBank(page.request, mbankFile([['2026-12-02', 'Wypłata z bankomatu', '', -200]]));
  const totals = async () => (await page.request.get('/api/bank/transactions/totals')).json();

  const cash = await (
    await page.request.post('/api/bank/transactions', {
      data: { date: '2026-12-02', amount: 200, description: 'Gotówka z bankomatu' },
    })
  ).json();
  expect(await totals()).toMatchObject({ expenses: 0, transfers: 1, count: 1 });
  expect((await page.request.delete(`/api/bank/transactions/${cash.id}`)).ok()).toBe(true);
  expect(await totals()).toMatchObject({ expenses: 200, transfers: 0 });

  const second = await (
    await uploadBank(
      page.request,
      mbankFile([['2026-12-03', 'Przelew z konta', '', 200]], OTHER_ACCOUNT, 'b.csv'),
    )
  ).json();
  expect(await totals()).toMatchObject({ expenses: 0, transfers: 1, count: 1 });
  expect((await page.request.delete(`/api/imports/${second.id}`)).ok()).toBe(true);
  expect(await totals()).toMatchObject({ expenses: 200, transfers: 0 });
});

const MONTHS = [
  mbankFile([['2026-10-31', 'Wynagrodzenie', 'Firma Przykład', 100, 1000]], undefined, 'pazdziernik.csv'),
  mbankFile([['2026-11-30', 'Wynagrodzenie', 'Firma Przykład', 200, 1200]], undefined, 'listopad.csv'),
  mbankFile([['2026-12-31', 'Wynagrodzenie', 'Firma Przykład', 300, 1500]], undefined, 'grudzien.csv'),
];

async function uploadMonths(page: Page): Promise<number[]> {
  const ids: number[] = [];
  for (const file of MONTHS) ids.push((await (await uploadBank(page.request, file)).json()).id);
  return ids;
}

const accountBalance = async (page: Page) => {
  const [a] = await (await page.request.get('/api/bank/accounts')).json();
  return { balance: a.balance, balanceDate: a.balanceDate, balanceSource: a.balanceSource };
};

test('undoing the last of three statements brings back the balance of the one before @phone', async ({
  page,
}) => {
  await signUp(page);
  await uploadMonths(page);
  await page.goto('/accounts');
  const row = page.getByRole('row', { name: /mBank …0001/ });
  await expect(row).toContainText(/1\s?500,00/);

  await page.goto('/import?from=bank');
  const upload = page.getByRole('row', { name: /grudzien\.csv/ });
  await upload.getByRole('button', { name: 'Cofnij' }).click();
  await upload.getByRole('button', { name: 'Usuń 1 operacji' }).click();
  await expect(page.getByRole('row', { name: /grudzien\.csv/ })).toHaveCount(0);

  await page.goto('/accounts');
  await expect(row).toContainText(/1\s?200,00/);
  expect(await accountBalance(page)).toEqual({
    balance: 1200,
    balanceDate: '2026-11-30',
    balanceSource: 'file',
  });
});

test('undoing a middle statement keeps the balance, undoing all removes it', async ({ page }) => {
  await signUp(page);
  const [oct, nov, dec] = await uploadMonths(page);
  const undo = async (id: number) =>
    expect((await page.request.delete(`/api/imports/${id}`)).ok()).toBe(true);

  await undo(nov);
  expect(await accountBalance(page)).toEqual({
    balance: 1500,
    balanceDate: '2026-12-31',
    balanceSource: 'file',
  });
  await undo(dec);
  expect(await accountBalance(page)).toEqual({
    balance: 1000,
    balanceDate: '2026-10-31',
    balanceSource: 'file',
  });
  await undo(oct);
  expect(await accountBalance(page)).toEqual({ balance: null, balanceDate: null, balanceSource: null });
});

test('undoing a statement brings back a balance typed in by hand', async ({ page }) => {
  await signUp(page);
  const [oct] = await uploadMonths(page);
  const [account] = await (await page.request.get('/api/bank/accounts')).json();
  const typed = { balance: 1300, balanceDate: '2026-12-15' };
  const withDecember = { balance: 1600, balanceDate: typed.balanceDate, balanceSource: 'manual' };
  expect((await page.request.patch(`/api/bank/accounts/${account.id}`, { data: typed })).ok()).toBe(true);
  const late = mbankFile(
    [['2027-01-31', 'Wynagrodzenie', 'Firma Przykład', 400, 1900]],
    undefined,
    'styczen.csv',
  );
  const jan = (await (await uploadBank(page.request, late)).json()).id;
  expect((await accountBalance(page)).balance).toBe(1900);

  expect((await page.request.delete(`/api/imports/${jan}`)).ok()).toBe(true);
  expect(await accountBalance(page)).toEqual(withDecember);
  expect((await page.request.delete(`/api/imports/${oct}`)).ok()).toBe(true);
  expect(await accountBalance(page)).toEqual(withDecember);
});

test('default categories come even after an own category was added first', async ({ page }) => {
  await signUp(page);
  const own = await page.request.post('/api/bank/categories', { data: { name: 'Konie' } });
  expect(own.ok()).toBe(true);
  const names = (await (await page.request.get('/api/bank/categories')).json()).map(
    (c: { name: string }) => c.name,
  );
  expect(names).toEqual(expect.arrayContaining(['Konie', 'Jedzenie', 'Rozrywka i podróże']));
  // Companies come from the list in the app, not from rules copied to the home.
  expect(await (await page.request.get('/api/bank/rules')).json()).toEqual([]);

  await uploadBank(page.request, mbankFile([['2026-12-05', 'ZABKA Z1234 WARSZAWA', '', -12.5]]));
  const tx = await (await page.request.get('/api/bank/transactions')).json();
  expect(tx.items[0].category).toBe('Jedzenie');
});

test('a file with several accounts saves each on its own, and their transfer counts as own @phone', async ({
  page,
}) => {
  await signUp(page);
  await page.goto('/import');
  await page.getByRole('button', { name: /^mBank/ }).click();
  await page
    .getByRole('region', { name: 'Lista operacji' })
    .getByRole('button', { name: 'Jak to zrobić?' })
    .click();
  await expect(page.getByRole('dialog')).toContainText(
    /Układ potwierdzili na prawdziwych plikach autorzy innych projektów/,
  );
  await page.keyboard.press('Escape');
  await page
    .getByRole('region', { name: 'Lista operacji' })
    .locator('input[type=file]')
    .setInputFiles('integrations/mbank/examples/operations.csv');
  await expect(page.getByText('Konto 1 z 2 w tym pliku')).toBeVisible();
  await expect(page.getByText(/mBank …0001/).first()).toBeVisible();
  await noSidewaysScroll(page);
  await page.getByRole('button', { name: 'Zapisz 2 nowych' }).click();
  await page.getByRole('button', { name: 'Zrobię to później' }).click();
  await expect(page.getByText('Konto 2 z 2 w tym pliku')).toBeVisible();
  await page.getByRole('button', { name: 'Zapisz 1 nowych' }).click();
  await page.getByRole('button', { name: 'Zrobię to później' }).click();
  await expect(page.getByTestId('import-done').getByRole('link', { name: 'mBank …0002' })).toBeVisible();

  const accounts = await (await page.request.get('/api/bank/accounts')).json();
  expect(accounts.map((a: { name: string }) => a.name)).toEqual(['mBank …0001', 'mBank …0002']);
  // The whole number from the other file of the bank finds the account and completes its number.
  const file = {
    name: 'zestawienie.csv',
    mimeType: 'text/csv',
    buffer: readFileSync('integrations/mbank/examples/summary.csv'),
  };
  const summary = await (await page.request.post('/api/bank/import', { multipart: { file } })).json();
  expect(summary.accountId).toBe(accounts[0].id);
  const [first] = await (await page.request.get('/api/bank/accounts')).json();
  expect(first.number).toBe('11114000000000000000000001');
  // The balance of 10 October less the transfer of the 12th from the list.
  expect(first.balance).toBe(5101.6);
});

test('every bank on the list reads its own example', async ({ page }) => {
  await signUp(page);
  for (const [bank, count] of Object.entries({
    pko: 3,
    ing: 2,
    millennium: 2,
    alior: 3,
    erste: 3,
    bnp: 2,
    revolut: 3,
  })) {
    const name = `account.${bank === 'bnp' ? 'xlsx' : 'csv'}`;
    const file = {
      name,
      mimeType: 'application/octet-stream',
      buffer: readFileSync(`integrations/${bank}/examples/${name}`),
    };
    const seen = await (await page.request.post('/api/imports/recognise', { multipart: { file } })).json();
    expect(seen, bank).toEqual({ target: 'bank' });
    const saved = await (await page.request.post('/api/bank/import', { multipart: { file } })).json();
    expect(saved, bank).toMatchObject({ rowsNew: count, rowsDup: 0 });
    const again = await (await page.request.post('/api/bank/import', { multipart: { file } })).json();
    expect(again, bank).toMatchObject({ rowsNew: 0, rowsDup: count, accountId: saved.accountId });
  }
});
