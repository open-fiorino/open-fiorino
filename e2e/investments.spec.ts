import { expect, test } from '@playwright/test';
import { noSidewaysScroll, signUp, upload, xtbFile } from './helpers';

const HISTORY: Parameters<typeof xtbFile>[0] = [
  ['Deposit', null, '2020-01-02T08:00:00', 5000, 'Blik'],
  ['Stock purchase', 'AAA.PL', '2020-01-02T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
  ['Stock purchase', 'AAA.PL', '2021-06-01T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
  ['Stock sell', 'AAA.PL', '2022-06-01T10:00:00', 650, 'CLOSE BUY 5 @ 130.00'],
];

test('from sign-up to the chart of an XTB file in three screens @phone', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/witaj$/);
  await page.getByRole('link', { name: 'Załóż konto' }).first().click();
  await page.getByLabel('Imię').fill('Ola');
  await page.getByLabel('E-mail').fill(`ola-${Date.now()}-${Math.random()}@example.com`);
  await page.getByLabel('Hasło').fill('correct-horse');
  await page.getByRole('button', { name: 'Załóż konto' }).click();

  await expect(page).toHaveURL(/\/start$/);
  await page.getByLabel('Nazwa domu').fill('Dom Oli');
  await page.getByRole('button', { name: /Inwestowanie/ }).click();
  await noSidewaysScroll(page);
  await page.getByRole('button', { name: 'Dalej' }).click();

  await page.locator('input[type=file]').first().setInputFiles(xtbFile(HISTORY));
  await expect(page).toHaveURL(/\/inwestycje$/);
  const chart = page.getByRole('slider', { name: 'Zysk i strata dzień po dniu' });
  await expect(chart).toBeVisible();
  await expect(page.getByText(/Na minusie przez/).first()).toBeVisible();
  await expect(page.getByText(/Na plusie przez/).first()).toBeVisible();
  await noSidewaysScroll(page);

  await chart.focus();
  await chart.press('Home');
  await expect(chart).toHaveAttribute('aria-valuetext', /2 sty 2020.*Zakup: 10/);
  await chart.press('PageUp');
  await expect(chart).toHaveAttribute('aria-valuetext', /1 cze 2021.*Zakup: 10/);
});

test('the table, the chart and the totals agree', async ({ page }) => {
  await signUp(page);
  expect((await upload(page.request, xtbFile(HISTORY))).ok()).toBe(true);
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
  const p = await (await page.request.get('/api/investments/portfolio')).json();
  const s = await (await page.request.get('/api/investments/series')).json();
  const last = s.dates.length - 1;
  expect(s.value[last]).toBeCloseTo(p.totals.value, 2);
  expect(p.holdings.reduce((a: number, h: { value: number }) => a + h.value, 0)).toBeCloseTo(
    p.totals.value,
    1,
  );
  expect(p.holdings[0]).toMatchObject({ quantity: 15, cost: 1500, realized: 150 });
  expect(p.totals.total).toBeCloseTo(p.totals.open + p.totals.realized + p.totals.income, 1);
});

test('uploading twice adds nothing, undo removes everything', async ({ page }) => {
  await signUp(page);
  await upload(page.request, xtbFile(HISTORY));
  const again = await (await upload(page.request, xtbFile(HISTORY))).json();
  expect(again).toMatchObject({ rowsNew: 0, rowsDup: 4 });

  await page.goto('/import');
  const row = page.getByRole('row', { name: /historia.xlsx/ }).last();
  await row.getByRole('button', { name: 'Cofnij' }).click();
  await row.getByRole('button', { name: 'Usuń 4 operacji' }).click();
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/operations')).json()).total)
    .toBe(0);
});

test('a broken XTB file explains itself', async ({ page }) => {
  await signUp(page);
  const r = await page.request.post('/api/imports/broker', {
    multipart: {
      file: { name: 'x.csv', mimeType: 'text/csv', buffer: Buffer.from('a;b\n1;2') },
      adapter: 'xtb',
    },
  });
  expect(r.status()).toBe(400);
  expect((await r.json()).message).toContain('Cash Operations');
});

test('add a trade by hand, a repeated one needs a confirmation @phone', async ({ page }) => {
  await signUp(page);
  await page.goto('/inwestycje');
  const add = async () => {
    await page.getByLabel('Data').fill('2023-03-01');
    await page.getByLabel('Symbol waloru').fill('BBB.PL');
    await page.getByLabel('Liczba sztuk').fill('3');
    await page.getByLabel('Cena jednej sztuki').fill('50');
    await page.getByRole('button', { name: 'Dodaj', exact: true }).click();
  };
  await page.getByRole('button', { name: 'Dodaj transakcję ręcznie' }).click();
  await add();
  await expect(page.getByRole('slider', { name: /Zysk i strata/ })).toBeVisible();
  await page.getByRole('button', { name: 'Dodaj transakcję', exact: true }).click();
  await add();
  await expect(page.getByText('Taka operacja z tego dnia już jest')).toBeVisible();
  await page.getByRole('button', { name: 'Zapisz mimo to' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  const ops = await (await page.request.get('/api/investments/operations')).json();
  expect(ops.total).toBe(2);
});

test('trades typed in earlier give way to the same ones from a file', async ({ page }) => {
  await signUp(page);
  await upload(page.request, xtbFile([['Deposit', null, '2020-01-02T08:00:00', 5000, 'Blik']]));
  const account = (await (await page.request.get('/api/investments/portfolio')).json()).accounts[0].id;
  await page.request.post('/api/investments/operations', {
    data: {
      accountId: account,
      items: [{ type: 'buy', date: '2020-01-02', symbol: 'AAA.PL', quantity: 10, price: 100 }],
    },
  });
  const r = await (await upload(page.request, xtbFile(HISTORY))).json();
  expect(r.replacedManual).toBe(1);
  expect((await (await page.request.get('/api/investments/operations')).json()).total).toBe(4);
});

test('shares without quotes are marked and valued at the last trade', async ({ page }) => {
  await signUp(page);
  await upload(
    page.request,
    xtbFile([['Stock purchase', 'BRAK.PL', '2024-01-02T10:00:00', -100, 'OPEN BUY 2 @ 50']]),
  );
  await page.goto('/inwestycje');
  await expect(page.getByText('bez notowań')).toBeVisible();
  const p = await (await page.request.get('/api/investments/portfolio')).json();
  expect(p.holdings[0]).toMatchObject({ value: 100, priceSource: 'traded' });
});

test('a trade saved while an older answer is on its way shows up', async ({ page }) => {
  // Somebody else already has these shares, so no price download reloads the page later.
  await signUp(page);
  await upload(
    page.request,
    xtbFile([['Stock purchase', 'CCC.PL', '2023-03-01T10:00:00', -100, 'OPEN BUY 1 @ 100']]),
  );
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
  await signUp(page);

  let saved = () => {};
  const afterSave = new Promise<void>((resolve) => (saved = resolve));
  let held = false;
  await page.route('**/api/investments/series*', async (route) => {
    const response = await route.fetch();
    if (!held) {
      held = true;
      await afterSave;
    }
    await route.fulfill({ response }).catch(() => {});
  });
  await page.goto('/inwestycje');
  await page.getByRole('button', { name: 'Dodaj transakcję ręcznie' }).click();
  await page.getByLabel('Data').fill('2023-03-01');
  await page.getByLabel('Symbol waloru').fill('CCC.PL');
  await page.getByLabel('Liczba sztuk').fill('3');
  await page.getByLabel('Cena jednej sztuki').fill('50');
  await page.getByRole('button', { name: 'Dodaj', exact: true }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  saved();
  await expect(page.getByRole('slider', { name: /Zysk i strata/ })).toBeVisible();
});

const FOREIGN: Parameters<typeof xtbFile>[0] = [
  ['Deposit', null, '2024-01-02T08:00:00', 5000, 'Blik'],
  ['Stock purchase', 'AAPL.US', '2024-01-02T16:00:00', -3800, 'OPEN BUY 10 @ 100.00'],
];

test('one company in its quote currency, the switch stays in the address @phone', async ({ page }) => {
  await signUp(page);
  expect((await upload(page.request, xtbFile(FOREIGN))).ok()).toBe(true);
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
  const [h] = (await (await page.request.get('/api/investments/portfolio')).json()).holdings;
  expect(h.quote).toMatchObject({ currency: 'USD', avgCost: 100 });
  // The file paid 3.80 zł for a dollar, the test rate of NBP is 4.00 zł: 10 x 100 USD x 0.20 zł.
  expect(h.quote.fromFx).toBeCloseTo(200, 1);
  expect(h.quote.fromPrice + h.quote.fromFx).toBeCloseTo(h.profit, 1);

  await page.goto(`/inwestycje?walor=${h.instrumentId}`);
  const currency = page.getByRole('group', { name: 'Waluta' });
  await expect(currency.getByRole('button', { name: 'USD' })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByRole('heading', { name: /USD na (plusie|minusie)/ })).toBeVisible();
  await expect(page.getByText('Wpływ kursu walutowego', { exact: true })).toBeVisible();
  await expect(page.getByText('+200,00 zł').first()).toBeVisible();
  await noSidewaysScroll(page);

  await currency.getByRole('button', { name: 'zł' }).click();
  await expect(page).toHaveURL(/waluta=PLN/);
  await expect(page.getByRole('heading', { name: /zł na (plusie|minusie)/ })).toBeVisible();
  await page.reload();
  await expect(currency.getByRole('button', { name: 'zł' })).toHaveAttribute('aria-pressed', 'true');
  await noSidewaysScroll(page);
});

test('the rate of a trade: typed in, from the amount, else NBP of the day', async ({ page }) => {
  await signUp(page);
  const trade = { type: 'buy', symbol: 'AAPL.US', quantity: 10, price: 100 };
  const r = await page.request.post('/api/investments/operations', {
    data: {
      newAccount: { name: 'XTB' },
      items: [
        { ...trade, date: '2024-01-02', fxRate: 3.9 },
        { ...trade, date: '2024-01-03', amount: 3950 },
        { ...trade, date: '2024-01-04' },
      ],
    },
  });
  expect((await r.json()).rows).toMatchObject([
    { status: 'added', amount: 3900, fxRate: 3.9, fxSource: 'entered' },
    { status: 'added', amount: 3950, fxRate: 3.95, fxSource: 'account' },
    { status: 'added', amount: 4000, fxRate: 4, fxSource: 'nbp' },
  ]);
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
  const [h] = (await (await page.request.get('/api/investments/portfolio')).json()).holdings;
  expect(h.cost).toBeCloseTo(3900 + 3950 + 4000, 2);
  expect(h.quote.avgCost).toBeCloseTo(100, 4);
});

test('a sale with profit is listed also when the share was bought again @phone', async ({ page }) => {
  await signUp(page);
  await upload(
    page.request,
    xtbFile([
      ['Stock purchase', 'AAA.PL', '2024-07-07T10:00:00', -7022, 'OPEN BUY AAA.PL 100 @ 70.22'],
      ['Stock sell', 'AAA.PL', '2025-01-07T10:00:00', 7288, 'CLOSE BUY AAA.PL 100 @ 72.88'],
      ['Stock purchase', 'AAA.PL', '2025-10-07T10:00:00', -1000, 'OPEN BUY AAA.PL 10 @ 100.00'],
      ['Stock sell', 'AAA.PL', '2026-02-07T10:00:00', 450, 'CLOSE BUY AAA.PL 5 @ 90.00'],
    ]),
  );
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
  await page.goto('/inwestycje');
  const card = page.getByTestId('sales');
  await expect(card.getByRole('row').filter({ hasText: 'AAA' })).toHaveCount(2);
  await expect(card).toContainText('+266,00');
  await expect(card).toContainText('−50,00');
  await expect(page.getByRole('row', { name: /Pokaż wykres/ })).toContainText('ze sprzedaży +216,00');

  await card.getByRole('button', { name: '2025', exact: true }).click();
  await expect(card.getByRole('row').filter({ hasText: 'AAA' })).toHaveCount(1);
  await expect(page).toHaveURL(/sprzedane=2025/);
  await noSidewaysScroll(page);
});
