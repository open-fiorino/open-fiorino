import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { apiToken, mcp, signUp } from './helpers';

const BOSSA = {
  name: 'bossa-sample.csv',
  mimeType: 'text/csv',
  buffer: readFileSync('samples/bossa-sample.csv'),
};

const portfolio = async (page: Page, query = '') =>
  (await page.request.get(`/api/investments/portfolio${query}`)).json();

test('an IKZE at ING Makler kept by hand and by an agent gets a chart and its group @phone', async ({
  page,
  baseURL,
}) => {
  await signUp(page);
  await page.goto('/ustawienia/inwestowanie');
  const form = page.locator('form', { has: page.getByRole('heading', { name: 'Nowy rachunek' }) });
  await form.getByLabel('Nazwa rachunku').fill('Emerytura');
  await form.getByLabel('Makler', { exact: true }).selectOption({ label: 'ING Makler' });
  await form.getByLabel('Rodzaj rachunku').selectOption({ label: 'IKZE' });
  await form.getByRole('button', { name: 'Dodaj rachunek' }).click();
  await expect(form.getByText('Rachunek dodany.')).toBeVisible();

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

  await page.goto('/inwestycje');
  await page.getByRole('button', { name: 'Dodaj transakcję' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Rachunek').selectOption({ label: 'Emerytura · ING Makler (PLN)' });
  await dialog.getByLabel('Data').fill('2024-03-01');
  await dialog.getByLabel('Symbol waloru').fill('CDR.PL');
  await dialog.getByLabel('Liczba sztuk').fill('1');
  await dialog.getByLabel('Cena jednej sztuki').fill('110');
  await dialog.getByRole('button', { name: 'Dodaj' }).click();
  await expect(dialog).toBeHidden();

  await expect(page.locator('ui-time-chart').first()).toBeVisible();
  await page.getByRole('link', { name: 'Rachunki', exact: true }).and(page.locator('ui-tabs a')).click();
  const group = page.getByRole('region', { name: 'IKZE' });
  await expect(group.getByRole('button', { name: /Emerytura/ })).toContainText('ING Makler');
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

  await page.goto('/inwestycje/rachunki');
  const group = page.getByRole('region', { name: /PPK/ });
  await expect(group).toContainText('+250,00 zł od 31 sty 2025, z wpłatami');
  await expect(page.getByText('Ich zmiana obejmuje wpłaty')).toBeVisible();
});

test('a Bossa file is recognised by itself and a second upload adds nothing', async ({ page }) => {
  await signUp(page);
  await page.goto('/import');
  await page.locator('input[type=file]').first().setInputFiles(BOSSA);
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
  await expect(page.getByText('Nie rozpoznaję układu tego pliku. Wskaż kolumny ręcznie.')).toBeVisible();
  await page.getByLabel('Kolumna z datą').selectOption({ index: 0 });
  await page.getByLabel('Rodzaj operacji').selectOption({ index: 1 });
  await page.getByLabel('Kolumna z kwotą').selectOption({ index: 2 });
  await page.getByRole('button', { name: 'Wgraj plik' }).click();
  await expect(page.getByText(/Dodane: 2\soperacje/)).toBeVisible();
  const ops = await (await page.request.get('/api/investments/operations')).json();
  expect(ops.items.map((o: { type: string; amount: number }) => [o.type, o.amount])).toEqual([
    ['withdrawal', -100],
    ['deposit', 500],
  ]);
});
