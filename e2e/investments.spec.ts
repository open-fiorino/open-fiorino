import { expect, test } from '@playwright/test';
import {
  importBrokerFile,
  mbankFile,
  noSidewaysScroll,
  signUp,
  upload,
  uploadBank,
  viewLink,
  xtbFile,
} from './helpers';
import { onDay } from './on-day';

/** A business is counted in a year with checked rules (apps/api/src/tax). */
const inTaxYear = onDay('2026-12-20');

const HISTORY: Parameters<typeof xtbFile>[0] = [
  ['Deposit', null, '2020-01-02T08:00:00', 5000, 'Blik'],
  ['Stock purchase', 'AAA.PL', '2020-01-02T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
  ['Stock purchase', 'AAA.PL', '2021-06-01T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
  ['Stock sell', 'AAA.PL', '2022-06-01T10:00:00', 650, 'CLOSE BUY 5 @ 130.00'],
];

test('from sign-up to the chart of an XTB file in three screens @phone', async ({ page }) => {
  await page.goto('/');
  await expect(page).toHaveURL(/\/sign-in$/);
  await page.getByText('Nowe konto', { exact: true }).click();
  await page.getByLabel('Imię').fill('Ola');
  await page.getByLabel('E-mail').fill(`ola-${Date.now()}-${Math.random()}@example.com`);
  await page.getByLabel('Hasło').fill('correct-horse');
  await page.getByRole('button', { name: 'Załóż konto' }).click();

  await expect(page).toHaveURL(/\/start$/);
  await page.getByLabel('Nazwa domu').fill('Dom Oli');
  await page.getByRole('button', { name: /Inwestowanie/ }).click();
  await noSidewaysScroll(page);
  await page.getByRole('button', { name: 'Dalej' }).click();

  await importBrokerFile(page, xtbFile(HISTORY));
  await expect(page).toHaveURL(/\/investments$/);
  const chart = page.getByRole('slider', { name: 'Zysk i strata dzień po dniu' });
  await expect(chart).toBeVisible();
  await noSidewaysScroll(page);

  await chart.focus();
  await chart.press('Home');
  await expect(chart).toHaveAttribute('aria-valuetext', /2\ssty\s2020.*Zakup: 10/);
  await chart.press('PageUp');
  await expect(chart).toHaveAttribute('aria-valuetext', /1\scze\s2021.*Zakup: 10/);

  await page.goto('/investments/results');
  await expect(page.getByText(/Na minusie przez/).first()).toBeVisible();
  await page
    .getByRole('button', { name: /Pokaż na wykresie/ })
    .last()
    .click();
  await expect(page).toHaveURL(/\/investments\?from=2020-01-02&to=/);
  await expect(page.getByText('Przybliżony jeden okres z listy.')).toBeVisible();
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
  await page.goto('/investments');
  const add = async () => {
    await page.getByLabel('Data').fill('2023-03-01');
    await page.getByLabel('Symbol spółki lub funduszu').fill('BBB.PL');
    await page.getByLabel('Liczba sztuk').fill('3');
    await page.getByLabel('Cena jednej sztuki').fill('50');
    await page.getByRole('button', { name: 'Dodaj', exact: true }).click();
  };
  // The first step is an account; the transaction asked for follows.
  await page.getByRole('button', { name: 'Dodaj transakcję ręcznie' }).click();
  await page.getByLabel('Nazwa konta').fill('Makler');
  await page.getByRole('dialog').getByRole('button', { name: 'Dodaj konto' }).click();
  await expect(page.getByRole('dialog', { name: 'Dodaj transakcję' })).toBeVisible();
  await add();
  await expect(page.getByRole('dialog')).toBeHidden();
  await page.goto('/investments');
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
  await page.goto('/investments/assets');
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
  await page.request.post('/api/investments/accounts', { data: { name: 'Makler', broker: 'other' } });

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
  await page.goto('/investments');
  await page.getByRole('button', { name: 'Dodaj transakcję ręcznie' }).click();
  await page.getByLabel('Data').fill('2023-03-01');
  await page.getByLabel('Symbol spółki lub funduszu').fill('CCC.PL');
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

test('one currency for the whole section, remembered on the device @phone', async ({ page }) => {
  await signUp(page);
  expect((await upload(page.request, xtbFile(FOREIGN))).ok()).toBe(true);
  const portfolio = async (money = '') =>
    (await page.request.get(`/api/investments/portfolio${money && `?money=${money}`}`)).json();
  await expect.poll(async () => (await portfolio()).syncing).toBe(false);
  const [h] = (await portfolio()).holdings;
  expect(h.quote).toMatchObject({ currency: 'USD', avgCost: 100 });
  // The file paid 3.80 zł for a dollar, the test rate of NBP is 4.00 zł: 10 x 100 USD x 0.20 zł.
  expect(h.quote.fromFx).toBeCloseTo(200, 1);
  expect(h.quote.fromPrice + h.quote.fromFx).toBeCloseTo(h.profit, 1);
  expect(h.shown).toMatchObject({ currency: 'PLN', value: h.value, profit: h.profit });

  const own = (await portfolio('original')).holdings[0].shown;
  expect(own).toMatchObject({ currency: 'USD', avgCost: 100, value: h.quote.value });
  // In dollars the cost is what the zloty paid were worth at the NBP rate of that day.
  const usd = await portfolio('USD');
  expect(usd.currency).toBe('USD');
  expect(usd.totals.cost).toBeCloseTo(3800 / 4, 2);
  expect(usd.totals.value).toBeCloseTo(h.quote.value, 1);
  // Nobody holds euro here: its rates come when first asked for.
  expect((await portfolio('EUR')).totals.cost).toBeCloseTo(3800 / 4, 2);

  await page.goto('/investments/assets');
  const currency = page.getByRole('group', { name: 'Waluta' });
  const row = page.locator('app-holdings-table tbody tr').first();
  await expect(currency.getByRole('button', { name: 'PLN' })).toHaveAttribute('aria-pressed', 'true');
  await expect(row).toContainText('zł');
  await expect(row).not.toContainText('USD');
  await currency.getByRole('button', { name: 'Oryginalna' }).click();
  await expect(row).toContainText('USD');
  await expect(row).not.toContainText('zł');
  await noSidewaysScroll(page);

  await page.goto(`/investments?asset=${h.instrumentId}`);
  // The old address of one share leads to its screen.
  await expect(page).toHaveURL(new RegExp(`/investments/assets/${h.instrumentId}$`));
  await expect(currency.getByRole('button', { name: 'Oryginalna' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Twój wynik' }).click();
  // Without a sign on a day when the invented price is what was paid.
  await expect(page.locator('ui-big-number .big')).toHaveText(/^[+−]?[\d\s,]+USD$/);
  await expect(page.getByText('Wpływ kursu walutowego', { exact: true })).toHaveCount(0);
  await currency.getByRole('button', { name: 'PLN' }).click();
  await expect(page.locator('ui-big-number .big')).toHaveText(/^[+−]?[\d\s,]+zł$/);
  await expect(page.getByText('Wpływ kursu walutowego', { exact: true })).toBeVisible();
  await expect(page.getByText('+200,00 zł').first()).toBeVisible();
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
  await page.goto('/investments/assets');
  await expect(page.getByRole('row', { name: /AAA/ })).toBeVisible();
  await page.goto('/investments/results');
  await expect(page.getByTestId('months')).toBeVisible();
  await expect(page.getByTestId('sales')).toHaveCount(0);
  await viewLink(page, 'Sprzedane').click();
  const card = page.getByTestId('sales');
  await expect(card.getByRole('row').filter({ hasText: 'AAA' })).toHaveCount(2);
  await expect(card).toContainText('+266,00');
  await expect(card).toContainText('−50,00');

  await card.getByRole('button', { name: '2025', exact: true }).click();
  await expect(card.getByRole('row').filter({ hasText: 'AAA' })).toHaveCount(1);
  await expect(page).toHaveURL(/view=sold&year=2025|year=2025&view=sold/);
  await noSidewaysScroll(page);

  // The year goes along to the other view; one without sales says so.
  await viewLink(page, 'Zysk i strata').click();
  await expect(page.getByRole('heading', { name: 'Miesiąc po miesiącu 2025' })).toBeVisible();
  await page.goto('/investments/results?view=sold&year=2024');
  await expect(card).toContainText('W 2024 nic nie sprzedano.');
  await card.getByText('Jak liczymy').click();
  await expect(card.getByText(/po kursach NBP/)).toBeVisible();
  await expect(card.getByRole('link', { name: 'Zobacz podatki' })).toHaveCount(0);
  await page.request.patch('/api/layout/features', { data: { tax: true } });
  await page.reload();
  await card.getByText('Jak liczymy').click();
  await expect(card.getByRole('link', { name: 'Zobacz podatki' })).toHaveAttribute('href', '/tax');
});

test('each purchase and sale has a close look with what came of it @phone', async ({ page }) => {
  await signUp(page);
  await upload(page.request, xtbFile(HISTORY));
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
  const ops = (await (await page.request.get('/api/investments/operations')).json()).items;
  const sale = ops.find((o: { type: string }) => o.type === 'sell');
  // Five of the ten bought in 2020 for 100 went for 130.
  expect(sale.outcome).toEqual({ result: 150, pct: 0.3, currency: 'PLN' });
  const first = ops.find(
    (o: { time: string; type: string }) => o.type === 'buy' && o.time.startsWith('2020'),
  );
  const look = await (await page.request.get(`/api/investments/operations/${first.id}`)).json();
  expect(look.purchase).toMatchObject({ quantity: 5, sold: 5, soldResult: 150 });
  expect(look.purchase.result).toBeCloseTo(look.purchase.value - 500 + 150, 1);

  await page.goto('/investments/operations');
  await page.getByRole('button', { name: /^Sprzedaż: AAA/ }).click();
  const panel = page.getByRole('dialog', { name: /^Sprzedaż: AAA/ });
  await expect(panel).toContainText('+150,00 zł · +30,0%');
  await expect(page).toHaveURL(/operation=\d+/);
  await noSidewaysScroll(page);
  await panel.getByRole('button', { name: '2 sty 2020' }).click();
  await expect(page.getByRole('dialog', { name: /^Zakup: AAA/ })).toContainText('Wynik tego zakupu do dziś');
  await page.goBack();
  await expect(panel).toBeVisible();
  await panel.getByRole('link', { name: 'Zobacz AAA.PL' }).click();
  await expect(page).toHaveURL(/\/investments\/assets\/\d+$/);
  await expect(page.getByTestId('lots').locator('tbody tr')).toHaveCount(2);
  await noSidewaysScroll(page);

  const stranger = await page.context().browser()!.newContext({ baseURL: test.info().project.use.baseURL });
  const other = await stranger.newPage();
  await signUp(other);
  expect((await other.request.get(`/api/investments/operations/${first.id}`)).status()).toBe(404);
  expect((await other.request.get(`/api/investments/instruments/${first.instrumentId}`)).status()).toBe(404);
  await stranger.close();
});

test('assets as a sorted list and as a map', async ({ page }) => {
  await signUp(page);
  await upload(
    page.request,
    xtbFile([
      ['Stock purchase', 'AAA.PL', '2024-01-02T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
      ['Stock purchase', 'ETFW.PL', '2024-01-02T10:00:00', -3000, 'OPEN BUY 30 @ 100.00'],
    ]),
  );
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
  await page.goto('/investments/assets');
  const rows = page.locator('app-holdings-table tbody tr');
  await expect(rows.first()).toContainText('ETFW');
  await page.getByRole('columnheader', { name: 'Nazwa' }).getByRole('button').click();
  await expect(rows.first()).toContainText('AAA');
  await page.getByRole('button', { name: 'Fundusze' }).click();
  await expect(rows).toHaveCount(1);
  await viewLink(page, 'Mapa').click();
  await expect(page).toHaveURL(/view=map/);
  await expect(page.getByRole('button', { name: 'Fundusze' })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('list', { name: 'Mapa portfela' }).getByRole('link', { name: /ETFW/ }).click();
  await expect(page).toHaveURL(/\/investments\/assets\/\d+$/);
});

test('a choice kept in the address leaves the page where it was, a new screen starts at its top', async ({
  page,
}) => {
  await signUp(page);
  await upload(page.request, xtbFile(HISTORY));
  await page.setViewportSize({ width: 1120, height: 500 });
  await page.goto('/investments');
  const year = page.getByRole('group', { name: 'Okres' }).getByRole('button', { name: 'Rok', exact: true });
  const whole = page.getByRole('group', { name: 'Okres' }).getByRole('button', { name: 'Całość' });
  const top = async () => (await whole.boundingBox())!.y;
  const before = await top();
  await page.evaluate(() => scrollTo(0, 80));
  await year.click();
  await expect(page).toHaveURL(/range=1y/);
  await expect(page.getByText(/własnych pieniędzy, od/)).toBeVisible();
  expect(await page.evaluate(() => scrollY)).toBe(80);
  // The longer text under the amount does not push the ranges into a new line.
  expect(await top()).toBeCloseTo(before - 80, 0);

  await page.getByRole('link', { name: 'Aktywa', exact: true }).click();
  await expect(page.getByRole('heading', { name: 'Co jest w portfelu' })).toBeVisible();
  await expect.poll(() => page.evaluate(() => scrollY)).toBe(0);
  await page.goBack();
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(60);
});

test('the percentage counts money put into the next purchase once', async ({ page }) => {
  await signUp(page);
  await upload(
    page.request,
    xtbFile([
      ['Stock purchase', 'BRAK.PL', '2025-01-02T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
      ['Stock sell', 'BRAK.PL', '2025-02-03T10:00:00', 1000, 'CLOSE BUY 10 @ 100.00'],
      ['Stock purchase', 'BRAKB.PL', '2025-02-04T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
      ['Stock sell', 'BRAKB.PL', '2025-03-04T10:00:00', 1100, 'CLOSE BUY 10 @ 110.00'],
    ]),
  );
  await page.goto('/investments');
  const big = page.locator('app-result-chart ui-big-number');
  await expect(big.getByRole('heading', { name: 'Zysk od początku' })).toBeVisible();
  await expect(big.locator('.big')).toHaveText(/^\+100\szł$/);
  await expect(big.locator('ui-pill')).toHaveText('+10,0%');
  await expect(big.getByText(/^z 1\s000\szł własnych pieniędzy/)).toBeVisible();
  const { totals } = await (await page.request.get('/api/investments/portfolio')).json();
  expect(totals).toMatchObject({ total: 100, own: 1000, share: 0.1 });
});

inTaxYear(
  'costs of nothing and a business without income say so instead of an empty chart @phone',
  async ({ page }) => {
    await signUp(page);
    await page.request.post('/api/investments/operations', {
      data: {
        newAccount: { name: 'Konto', broker: 'other', wrapper: 'regular' },
        items: [
          { type: 'deposit', date: '2026-03-01', amount: 1000 },
          { type: 'buy', date: '2026-03-02', symbol: 'CDR.PL', quantity: 1, price: 100 },
        ],
      },
    });
    await page.goto('/investments/costs');
    await expect(page.getByText('W tym czasie nie było żadnych opłat.')).toBeVisible();
    await expect(page.getByRole('slider')).toHaveCount(0);
    await expect(page.locator('ui-legend')).toBeHidden();

    const file = mbankFile([
      ['2026-12-10', 'Biuro rachunkowe', 'Biuro', -250],
      ['2026-09-10', 'Biuro rachunkowe', 'Biuro', -250],
    ]);
    const { accountId } = await (await uploadBank(page.request, file)).json();
    await page.request.post('/api/businesses', {
      data: { name: 'JDG', accountId, tax: 'linear', zus: 'full', vat: 'monthly' },
    });
    await page.goto('/businesses');
    await expect(page.getByText('W tych miesiącach nie było przychodu ani wypłat do domu.')).toBeVisible();
    await expect(page.getByRole('slider')).toHaveCount(0);
    await noSidewaysScroll(page);
  },
);
