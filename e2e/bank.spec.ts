import { expect, test } from '@playwright/test';
import { mbankFile, noSidewaysScroll, signUp, uploadBank } from './helpers';

const OTHER_ACCOUNT = '22 1140 2004 0000 3002 0000 0002';

const DECEMBER: Parameters<typeof mbankFile>[0] = [
  ['2026-12-12', 'PAYPAL *STEAM', '', -64.99],
  ['2026-12-10', 'Czynsz grudzień', 'Spółdzielnia Przykład', -900],
  ['2026-12-05', 'ZABKA Z1234 WARSZAWA', '', -12.5],
  ['2026-12-05', 'ZABKA Z1234 WARSZAWA', '', -12.5],
  ['2026-12-03', 'PAYPAL *STEAM', '', -20],
  ['2026-12-01', 'Wynagrodzenie', 'Firma Przykład', 5000],
];

test('upload a statement, set a category for similar ones, all by keyboard @phone', async ({ page }) => {
  await signUp(page);
  await page.goto('/import');
  await page.locator('app-bank-import input[type=file]').setInputFiles(mbankFile(DECEMBER));
  await expect(page.getByText(/mBank …0001.*6\soperacji, nowych 6/)).toBeVisible();
  await noSidewaysScroll(page);
  await page.getByRole('button', { name: 'Zapisz 6 nowych' }).click();
  await expect(page.getByText('Dodane: 6 transakcji.')).toBeVisible();
  await page.getByRole('link', { name: 'Zobacz transakcje' }).click();

  await expect(page.getByRole('heading', { name: 'Transakcje', level: 1 })).toBeVisible();
  await expect(page.getByRole('row', { name: /ZABKA/ }).first()).toContainText('Jedzenie i zakupy');
  await noSidewaysScroll(page);

  const search = page.getByLabel('Szukaj transakcji');
  await search.focus();
  await page.keyboard.type('steam');
  await expect(page.getByRole('row', { name: /PAYPAL/ })).toHaveCount(2);
  const first = page.getByRole('button', { name: /zmień kategorię: PAYPAL/ }).first();
  await first.focus();
  await page.keyboard.press('Enter');

  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Kategoria').selectOption({ label: 'Rozrywka' });
  await dialog.getByRole('checkbox', { name: /Zawsze tak dla podobnych/ }).focus();
  await page.keyboard.press('Space');
  await expect(dialog.getByLabel('Słowo z opisu')).toHaveValue('paypal steam');
  await dialog.getByLabel('Słowo z opisu').press('Enter');
  await expect(page.getByText('Zapisane. Reguła zmieniła też 1 transakcję.')).toBeVisible();
  await expect(page.getByRole('row', { name: /PAYPAL/ }).filter({ hasText: 'Rozrywka' })).toHaveCount(2);

  expect(
    (
      await uploadBank(
        page.request,
        mbankFile([['2026-12-20', 'PAYPAL *STEAM', '', -30]], undefined, 'b.csv'),
      )
    ).ok(),
  ).toBe(true);
  await page.reload();
  await page.getByLabel('Szukaj transakcji').fill('steam');
  await expect(page.getByRole('row', { name: /PAYPAL/ }).filter({ hasText: 'Rozrywka' })).toHaveCount(3);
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
  expect(await totals()).toMatchObject({ expenses: 100, income: 0, count: 3, transfers: 2 });

  await page.goto('/transakcje');
  await expect(page.getByText('Przelewy między własnymi kontami (2) nie liczą się')).toBeVisible();
  await expect(page.getByRole('row', { name: /Przelew na oszczędności/ })).toContainText('przelew własny');

  await page.getByRole('button', { name: /zmień kategorię: Przelew na oszczędności/ }).click();
  await page.getByRole('checkbox', { name: /Przelew między moimi kontami/ }).uncheck();
  await page.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByText('Zapisane.')).toBeVisible();
  expect(await totals()).toMatchObject({ expenses: 600, transfers: 1 });
});

test('an unknown CSV is read after pointing at its columns', async ({ page }) => {
  await signUp(page);
  await page.goto('/import');
  const csv = 'Dzień;Ile;Co\n05.12.2026;-45,10;Kino Przykład\n06.12.2026;120,00;Zwrot od Oli\n';
  await page
    .locator('app-bank-import input[type=file]')
    .setInputFiles({ name: 'inny.csv', mimeType: 'text/csv', buffer: Buffer.from(csv) });
  await expect(page.getByText('Nie rozpoznaję układu pliku inny.csv')).toBeVisible();
  await page.getByLabel('Kolumna z datą').selectOption({ label: 'Kolumna 1: Dzień' });
  await page.getByLabel('Kolumna z kwotą').selectOption({ label: 'Kolumna 2: Ile' });
  await page.getByLabel('Kolumna z opisem').selectOption({ label: 'Kolumna 3: Co' });
  await page.getByLabel('Format daty').selectOption('DMY');
  await page.getByRole('button', { name: 'Pokaż podgląd' }).click();
  await expect(page.getByText(/Inny bank.*2\soperacje/)).toBeVisible();
  await page.getByLabel('Nazwa nowego konta').fill('Konto w innym banku');
  await page.getByRole('button', { name: 'Zapisz 2 nowych' }).click();
  await expect(page.getByText('Dodane: 2 transakcje.')).toBeVisible();
  await expect(page.getByText('Konto: Konto w innym banku.')).toBeVisible();
});

test('cash spending by hand and a balance typed in for a day', async ({ page }) => {
  await signUp(page);
  await uploadBank(page.request, mbankFile([['2026-12-01', 'Sklep Przykład', '', -100]]));
  await page.goto('/transakcje');
  await page.getByRole('button', { name: 'Dodaj transakcję' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Kwota').fill('25');
  await dialog.getByLabel('Opis').fill('Lody');
  await dialog.getByRole('button', { name: 'Dodaj' }).click();
  await expect(page.getByText('Transakcja dodana.')).toBeVisible();
  await expect(page.getByRole('row', { name: /Lody/ })).toContainText('Gotówka');
  await expect(page.getByRole('row', { name: /Lody/ })).toContainText('−25,00');

  await page.getByRole('button', { name: 'Ustaw saldo: mBank …0001' }).click();
  await page.getByRole('dialog').getByLabel('Saldo', { exact: true }).fill('1000');
  await page.getByRole('dialog').getByLabel('Na dzień').fill('2026-11-30');
  await page.getByRole('button', { name: 'Zapisz saldo' }).click();
  await expect(page.locator('app-bank-accounts').getByRole('row', { name: /mBank …0001/ })).toContainText(
    '900,00',
  );
});

const PKO = `"Data operacji","Data waluty","Typ transakcji","Kwota","Waluta","Saldo po transakcji","Opis transakcji","",""
"2026-12-01","2026-12-01","Płatność kartą","-45.90","PLN","+4104.10","Lokalizacja: Adres: Sklep Przykład Miasto: Warszawa Kraj: POLSKA","",""
"2026-12-10","2026-12-10","Przelew na rachunek","+5000.00","PLN","+9104.10","Nazwa nadawcy: Firma Przykład","Tytuł: Wynagrodzenie","",""
`;

test('a file without an account number goes to the same account the second time', async ({ page }) => {
  await signUp(page);
  await page.goto('/import');
  const file = { name: 'pko.csv', mimeType: 'text/csv', buffer: Buffer.from(PKO) };
  const drop = page.locator('app-bank-import input[type=file]');
  await drop.setInputFiles(file);
  const account = page.getByLabel('Konto', { exact: true });
  await expect(account.locator('option:checked')).toHaveText('Nowe konto…');
  await page.getByRole('button', { name: 'Zapisz 2 nowych' }).click();
  await expect(page.getByText('Dodane: 2 transakcje.')).toBeVisible();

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
  expect(await totals()).toMatchObject({ expenses: 0, transfers: 2 });
  expect((await page.request.delete(`/api/bank/transactions/${cash.id}`)).ok()).toBe(true);
  expect(await totals()).toMatchObject({ expenses: 200, transfers: 0 });

  const second = await (
    await uploadBank(
      page.request,
      mbankFile([['2026-12-03', 'Przelew z konta', '', 200]], OTHER_ACCOUNT, 'b.csv'),
    )
  ).json();
  expect(await totals()).toMatchObject({ expenses: 0, transfers: 2 });
  expect((await page.request.delete(`/api/imports/${second.id}`)).ok()).toBe(true);
  expect(await totals()).toMatchObject({ expenses: 200, transfers: 0 });
});
