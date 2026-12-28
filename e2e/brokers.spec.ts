import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { noSidewaysScroll, apiToken, mcp, signUp, importBrokerFile } from './helpers';

const BOSSA = {
  name: 'bossa-sample.csv',
  mimeType: 'text/csv',
  buffer: readFileSync('integrations/bossa/examples/financial-columns.csv'),
};

const portfolio = async (page: Page, query = '') =>
  (await page.request.get(`/api/investments/portfolio${query}`)).json();

test('an IKZE at ING Makler kept by hand and by an agent gets a chart and its group @phone', async ({
  page,
  baseURL,
}) => {
  await signUp(page);
  await page.goto('/investments/accounts');
  await expect(page.getByRole('main').getByRole('textbox')).toHaveCount(0);
  await page.getByRole('button', { name: 'Dodaj konto' }).click();
  const form = page.getByRole('dialog', { name: 'Dodaj konto' });
  await form.getByLabel('Nazwa konta').fill('Emerytura');
  await form.getByLabel('Makler', { exact: true }).selectOption({ label: 'ING Makler' });
  await form.getByLabel('Rodzaj konta').selectOption({ label: 'IKZE' });
  await form.getByRole('button', { name: 'Dodaj konto' }).click();
  await expect(page.getByText(/^Konto dodane\./)).toBeVisible();
  await expect(form).toBeHidden();

  const { call } = await mcp(baseURL!, await apiToken(page.request));
  const [account] = (await call('list_accounts')).data;
  expect(account).toMatchObject({
    name: 'Emerytura',
    broker: 'ing',
    brokerLabel: 'ING Makler',
    wrapper: 'ikze',
  });
  const added = await call('add_transactions', {
    accountId: account.id,
    dryRun: false,
    transactions: [{ type: 'buy', date: '2024-02-01', symbol: 'CDR.PL', quantity: 2, price: 100 }],
  });
  expect(added.data.saved).toBe(true);

  await page.goto('/investments');
  await page.getByRole('button', { name: 'Dodaj transakcję' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Konto').selectOption({ label: 'Emerytura · ING Makler (PLN)' });
  await dialog.getByLabel('Data').fill('2024-03-01');
  await dialog.getByLabel('Symbol spółki lub funduszu').fill('CDR.PL');
  await dialog.getByLabel('Liczba sztuk').fill('1');
  await dialog.getByLabel('Cena jednej sztuki').fill('110');
  await dialog.getByRole('button', { name: 'Dodaj' }).click();
  await expect(dialog).toBeHidden();

  await expect(page.locator('ui-time-chart').first()).toBeVisible();
  await page.goto('/investments/accounts');
  const group = page.getByRole('region', { name: 'IKZE' });
  await expect(group.getByRole('button', { name: /^Emerytura/ })).toContainText('ING Makler');
  const series = await (await page.request.get(`/api/investments/series?type=ikze`)).json();
  expect(series.trades).toHaveLength(2);
  expect(series.dates.length).toBeGreaterThan(100);
  expect((await portfolio(page, '?type=regular')).totals).toBeUndefined();
});

test('a PPK with two stated values shows the change and no profit from contributions', async ({ page }) => {
  await signUp(page);
  const first = await page.request.post('/api/investments/operations', {
    data: {
      newAccount: { name: 'PPK z pracy', broker: 'other', brokerName: 'Fundusz PPK', wrapper: 'ppk' },
      items: [{ type: 'value', date: '2025-01-31', amount: 1000 }],
    },
  });
  expect(first.ok()).toBe(true);
  const [ppk] = (await portfolio(page)).accounts;
  const second = await page.request.post('/api/investments/operations', {
    data: { accountId: ppk.id, items: [{ type: 'value', date: '2025-06-30', amount: 1250 }] },
  });
  expect(second.ok()).toBe(true);

  const p = await portfolio(page);
  expect(p.accounts[0]).toMatchObject({
    brokerLabel: 'Fundusz PPK',
    wrapper: 'ppk',
    value: 1250,
    stated: { since: '2025-01-31', date: '2025-06-30', change: 250 },
  });
  expect(p.totals).toMatchObject({ value: 1250, total: 0 });

  await page.goto('/investments/accounts');
  const group = page.getByRole('region', { name: /PPK/ });
  await expect(group).toContainText('+250,00 zł od 31 sty 2025, z wpłatami');
  await expect(page.getByText('Ich zmiana obejmuje wpłaty')).toBeVisible();
});

test('a Bossa file is recognised by itself and a second upload adds nothing', async ({ page }) => {
  await signUp(page);
  await page.goto('/import');
  await importBrokerFile(page, BOSSA);
  await expect(page.getByText(/Dodane: 7\soperacji/)).toBeVisible();

  const again = await (await page.request.post('/api/imports/broker', { multipart: { file: BOSSA } })).json();
  expect(again).toMatchObject({ adapter: 'bossa', rowsNew: 0 });
  const [account] = (await portfolio(page)).accounts;
  expect(account).toMatchObject({ broker: 'bossa', brokerLabel: 'Bossa (DM BOŚ)', number: '00-00-123456' });
  const ops = await (await page.request.get('/api/investments/operations?source=file&pageSize=50')).json();
  expect(ops.items.map((o: { type: string }) => o.type).sort()).toEqual(
    ['buy', 'deposit', 'dividend', 'fee', 'fee', 'sell', 'tax'].sort(),
  );
});

test('an unknown brokerage file asks for its columns', async ({ page }) => {
  await signUp(page);
  await page.goto('/import');
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({
      name: 'inny-makler.csv',
      mimeType: 'text/csv',
      buffer: Buffer.from('Dzień;Co;Ile PLN\n2024-01-02;Wpłata;500\n2024-02-01;Wypłata;-100\n'),
    });
  await expect(page.getByRole('heading', { name: 'Co to za plik?' })).toBeVisible();
  await page.getByRole('button', { name: 'Historia od maklera' }).click();
  await expect(page.getByText('Nie rozpoznaję układu tego pliku. Wskaż kolumny ręcznie.')).toBeVisible();
  await page.getByLabel('Kolumna z datą').selectOption({ index: 0 });
  await page.getByLabel('Rodzaj operacji').selectOption({ index: 1 });
  await page.getByLabel('Kolumna z kwotą').selectOption({ index: 2 });
  await page.getByRole('button', { name: 'Pokaż podgląd' }).click();
  const review = page.getByTestId('broker-review');
  await review.getByRole('button', { name: /^Zwykły rachunek/ }).click();
  await review.getByRole('button', { name: /^Zapisz/ }).click();
  await expect(page.getByText(/Dodane: 2\soperacje/)).toBeVisible();
  const ops = await (await page.request.get('/api/investments/operations')).json();
  expect(ops.items.map((o: { type: string; amount: number }) => [o.type, o.amount])).toEqual([
    ['withdrawal', -100],
    ['deposit', 500],
  ]);
});

const example = (kind: string) => ({
  name: `${kind}.csv`,
  mimeType: 'text/csv',
  buffer: readFileSync(`integrations/bossa/examples/${kind}.csv`),
});

test('a broker shows where to get its files, the preview saves nothing and the kind is asked once @phone', async ({
  page,
}) => {
  await signUp(page);
  await page.goto('/import');
  await noSidewaysScroll(page);
  await page.getByRole('button', { name: 'Bossa (DM BOŚ)' }).click();
  const financial = page.getByRole('region', { name: 'Historia finansowa' });
  await expect(financial.getByRole('listitem')).toHaveCount(0);
  await financial.getByRole('button', { name: 'Jak to zrobić?' }).click();
  const how = page.getByRole('dialog', { name: 'Historia finansowa' });
  await expect(how.getByRole('listitem')).toHaveCount(3);
  await expect(how).toContainText('Wystarczy sam ten plik.');
  await how.getByRole('button', { name: 'Zamknij' }).click();
  await noSidewaysScroll(page);
  await financial.locator('input[type=file]').setInputFiles(example('financial'));

  const review = page.getByTestId('broker-review');
  await expect(review).toContainText(/Nowe: 8\soperacji/);
  const save = review.getByRole('button', { name: /^Zapisz 8 nowych/ });
  await expect(review.getByText(/Możesz pominąć i ustawić później/)).toBeVisible();
  await noSidewaysScroll(page);
  // Reading changed nothing.
  expect((await (await page.request.get('/api/imports')).json()).total).toBe(0);
  expect((await portfolio(page)).accounts).toEqual([]);

  await review.getByRole('button', { name: /^IKE / }).click();
  await save.click();
  await expect(page.locator('main').getByText(/Dodane: 8\soperacji/)).toBeVisible();
  expect((await portfolio(page)).accounts).toMatchObject([
    { broker: 'bossa', wrapper: 'ike', kindConfirmed: true },
  ]);

  // The other history lands on the same account and nobody asks about its kind again.
  await page.getByRole('button', { name: 'Importuj inny plik' }).click();
  await page.getByRole('button', { name: 'Bossa (DM BOŚ)' }).click();
  await page
    .getByRole('region', { name: 'Historia papierów' })
    .locator('input[type=file]')
    .setInputFiles(example('securities'));
  await expect(review.getByText('Rodzaj rachunku:')).toBeVisible();
  await expect(review.getByRole('button', { name: /^IKE / })).toHaveCount(0);
  await review.getByRole('button', { name: /^(Zapisz|Wszystko)/ }).click();
  await expect(page.getByText(/Konto: Bossa/)).toBeVisible();
  expect((await portfolio(page)).accounts).toHaveLength(1);

  // A new account may be of the same kind.
  await page.getByRole('button', { name: 'Importuj inny plik' }).click();
  await page.getByRole('button', { name: 'Bossa (DM BOŚ)' }).click();
  await page
    .getByRole('region', { name: 'Historia finansowa' })
    .locator('input[type=file]')
    .setInputFiles(example('financial'));
  await expect(review).toContainText(/już były: 8/);
  await review.getByRole('button', { name: /^Nowy rachunek/ }).click();
  await expect(review).toContainText(/Nowe: 8\soperacji/);
  await review.getByRole('button', { name: /^IKE / }).click();
  await review.getByRole('button', { name: /^Zapisz 8 nowych/ }).click();
  await expect(page.locator('main').getByText(/Dodane: 8\soperacji/)).toBeVisible();
  expect((await portfolio(page)).accounts).toHaveLength(2);
});

test('a file of another broker is named, an account nobody described asks for its kind', async ({ page }) => {
  await signUp(page);
  await page.goto('/import');
  await page.getByRole('button', { name: 'XTB' }).click();
  await page
    .getByRole('region', { name: 'Historia rachunku z xStation' })
    .locator('input[type=file]')
    .setInputFiles(example('financial'));
  await expect(page.getByText('wygląda na „Bossa (DM BOŚ): Historia finansowa”')).toBeVisible();

  await page.request.post('/api/imports/broker', { multipart: { file: example('financial') } });
  // Import asks nothing about accounts from before; Investments say it in one line.
  await page.goto('/import');
  await expect(page.getByText('Skąd masz plik?')).toBeVisible();
  await expect(page.getByText(/Rodzaj konta nie jest ustawiony/)).toHaveCount(0);
  await page.goto('/investments');
  await expect(page.getByText(/Rodzaj konta nie jest ustawiony: Bossa/)).toBeVisible();
  await page.getByRole('link', { name: 'Ustaw rodzaj' }).click();
  const dialog = page.getByRole('dialog', { name: 'Zmień konto' });
  await expect(dialog.getByText(/^Sprawdź rodzaj konta/)).toBeVisible();
  await dialog.getByLabel('Rodzaj konta').selectOption({ label: 'IKZE' });
  await dialog.getByLabel('Nazwa konta').fill('Emerytura');
  await dialog.getByRole('button', { name: 'Zapisz konto' }).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/investments\/accounts$/);
  await expect(page.getByText(/Rodzaj konta nie jest ustawiony/)).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'IKZE' })).toContainText('Emerytura');
  expect((await portfolio(page)).accounts).toMatchObject([{ wrapper: 'ikze', kindConfirmed: true }]);
});

test('the kind of an account can wait, a statement of a bank dropped among brokers finds its way @phone', async ({
  page,
}) => {
  await signUp(page);
  await page.goto('/import');
  const steps = page.getByRole('list', { name: 'Kroki importu' });
  await expect(steps.locator('[aria-current]')).toHaveText(/Bank lub makler/);
  await page.getByRole('button', { name: 'XTB' }).click();
  await expect(steps.locator('[aria-current]')).toHaveText(/Plik/);
  await page.goBack();
  await expect(page.getByRole('heading', { name: 'Skąd masz plik?' })).toBeVisible();

  await page.locator('app-source-import input[type=file]').last().setInputFiles(example('financial'));
  await expect(steps.locator('[aria-current]')).toHaveText(/Konto/);
  await noSidewaysScroll(page);
  await page
    .getByTestId('broker-review')
    .getByRole('button', { name: /^Zapisz 8 nowych/ })
    .click();
  await expect(page.locator('main').getByText(/Dodane: 8\soperacji/)).toBeVisible();
  expect((await portfolio(page)).accounts).toMatchObject([{ wrapper: 'regular', kindConfirmed: false }]);

  await page.getByRole('button', { name: 'Importuj inny plik' }).click();
  await page
    .locator('app-source-import input[type=file]')
    .last()
    .setInputFiles('integrations/pekao/examples/account.csv');
  await page.getByRole('button', { name: 'Zapisz 11 nowych' }).click();
  await page.getByRole('button', { name: 'Zrobię to później' }).click();
  await expect(page.getByText(/Dodane: 11\soperacji/)).toBeVisible();
});
