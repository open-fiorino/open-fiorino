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
  await page.getByRole('radio', { name: /Inwestycje z XTB/ }).click();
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

test('a wrong file explains itself', async ({ page }) => {
  await signUp(page);
  await page.goto('/import');
  await page
    .locator('input[type=file]')
    .first()
    .setInputFiles({ name: 'x.csv', mimeType: 'text/csv', buffer: Buffer.from('a;b\n1;2') });
  await expect(page.getByRole('alert')).toContainText('Cash Operations');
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
