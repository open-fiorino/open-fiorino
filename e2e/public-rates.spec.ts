import { expect, type Page, request, test } from '@playwright/test';
import { addMonths } from '../apps/api/src/common/dates';
import { headerAction, loanView, noSidewaysScroll, signUp } from './helpers';
import { call } from './home';
import { ownServer } from './own-server';

/**
 * The test server says: a reference rate of 5.75% since October 2023, 4% since the first of July last year and 3.75%
 * for 40 days; 6.01% on new home loans two months ago.
 */
const today = new Date().toISOString().slice(0, 10);
const year = Number(today.slice(0, 4));
const LOAN = {
  name: 'Mieszkanie',
  bank: 'Bank Przykład',
  amount: 300_000,
  firstDue: `${year - 1}-02-10`,
  months: 300,
  rate: 7.85,
  kind: 'equal',
};
const VARIABLE = { rateType: 'variable', indexName: 'WIBOR 3M', indexRate: 3.9, margin: 2 };
const add = async (page: Page, extra: object) =>
  (await call<{ id: number }>(page.request, 'POST', '/api/loans', { ...LOAN, ...extra })).id;

test('a loan that follows the market shows the reference rate and says when it moved @phone', async ({
  page,
}) => {
  await signUp(page);
  const id = await add(page, VARIABLE);
  await call(page.request, 'POST', `/api/loans/${id}/events`, {
    type: 'rate',
    date: `${year - 1}-09-10`,
    rate: 6,
  });
  await page.goto(`/loans/${id}`);
  const moved = page.getByTestId('reference-moved');
  await expect(moved).toContainText('z 4% na 3,75%');
  await loanView(page, 'Umowa i zmiany');
  const table = page.locator('ui-card', {
    has: page.getByRole('heading', { name: 'Historia oprocentowania' }),
  });
  await expect(table.getByRole('row').nth(1)).toContainText('4% – 5,75%');
  await expect(table.getByRole('row').nth(2)).toContainText('3,75% – 4%');
  await expect(table).toContainText('Stopa referencyjna Narodowego Banku Polskiego');
  await noSidewaysScroll(page);

  await moved.getByRole('button', { name: 'Zapisz nową stopę' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Data').fill(today);
  await dialog.getByLabel('Nowe oprocentowanie').fill('5.75');
  await dialog.getByRole('button', { name: 'Zapisz', exact: true }).click();
  await expect(moved).toHaveCount(0);
  // From the button in the header the window still opens on an overpayment.
  await (await headerAction(page, 'Nadpłata lub zmiana stopy')).click();
  await expect(dialog.getByLabel('Kwota nadpłaty')).toBeVisible();
});

test('a fixed rate, or one fixed until later, shows no reference rate as moved', async ({ page }) => {
  await signUp(page);
  const fixed = await add(page, {});
  const later = await add(page, { ...VARIABLE, rateType: 'periodic', fixedUntil: addMonths(today, 6) });
  for (const id of [fixed, later]) {
    const d = await call<{ reference: unknown[]; unrecorded: unknown }>(
      page.request,
      'GET',
      `/api/loans/${id}`,
    );
    expect(d.unrecorded).toBeNull();
    expect(d.reference.length > 0).toBe(id === later);
  }
  await page.goto(`/loans/${fixed}?view=terms`);
  await expect(page.getByRole('heading', { name: 'Historia oprocentowania' })).toBeVisible();
  await expect(page.getByText('NBP:')).toHaveCount(0);
  await expect(page.getByTestId('reference-moved')).toHaveCount(0);
});

test('a home loan stands beside the average of new ones; another loan does not', async ({ page }) => {
  await signUp(page);
  const home = await add(page, {});
  const me = await call<{ id: number }>(page.request, 'GET', '/api/auth/me');
  await call(page.request, 'POST', '/api/things', {
    kind: 'home',
    name: 'Mieszkanie',
    boughtOn: '2024-01-10',
    price: 500_000,
    owner: me.id,
    loanId: home,
  });
  const car = await add(page, { name: 'Auto' });
  await page.goto(`/loans/${home}?view=calculators&tool=average`);
  const card = page.getByTestId('average-rate');
  await expect(card).toContainText('7,85%');
  await expect(card).toContainText('6,01%');
  await expect(card).toContainText(/\+1,84\sp\.p\./);
  await expect(card).toContainText('Twoja jest wyższa');
  await expect(card).toContainText('Europejski Bank Centralny');
  await expect(card).not.toContainText('sprzed ponad');
  await page.goto(`/loans/${car}?view=calculators`);
  await expect(page.getByRole('heading', { name: 'Nadpłacać czy odkładać?' })).toBeVisible();
  await expect(card).toHaveCount(0);
});

test('WIBOR is offered only when switched on, and saved only with the form', async ({ page }) => {
  await signUp(page);
  expect((await call<{ wibor: unknown[] }>(page.request, 'GET', '/api/loans/choices')).wibor).toEqual([]);

  const server = await ownServer('wibor', { WIBOR_RATES: 'on' });
  try {
    const api = await request.newContext({ baseURL: server.baseURL });
    await call(api, 'POST', '/api/auth/register', {
      email: 'a@example.com',
      password: 'correct-horse',
      name: 'A',
    });
    await expect
      .poll(async () => (await call<{ wibor: unknown[] }>(api, 'GET', '/api/loans/choices')).wibor.length)
      .toBe(3);
    await page.context().addCookies((await api.storageState()).cookies);
    await page.goto(`${server.baseURL}/loans/new`);
    await page.getByRole('button', { name: /^Zmienn/ }).click();
    const offer = page.getByTestId('wibor');
    await expect(offer).toHaveCount(0);
    await page.getByLabel('Wskaźnik', { exact: true }).fill('POLSTR 1M');
    await expect(offer).toHaveCount(0);
    await page.getByLabel('Wskaźnik', { exact: true }).fill('wibor 3m');
    await expect(offer).toContainText('3,9%');
    await expect(offer).toContainText('ważniejsze jest jego pismo');
    await offer.getByRole('button', { name: 'Wpisz tę wartość' }).click();
    await expect(page.locator('input[name=indexRate]')).toHaveValue('3,9');
    expect(await call<unknown[]>(api, 'GET', '/api/loans')).toEqual([]);
    const asked = await server.sql(`SELECT 1 FROM shared_rates WHERE kind LIKE 'wibor%'`);
    expect(asked).toHaveLength(3);
  } finally {
    await server.stop();
  }
  // Switched off, nothing was asked for, though everything else was.
  const off = await ownServer('nowibor');
  try {
    await expect
      .poll(async () => (await off.sql(`SELECT 1 FROM shared_rates WHERE kind = 'nbp_ref'`)).length)
      .toBe(4);
    expect(await off.sql(`SELECT 1 FROM shared_rates WHERE kind LIKE 'wibor%'`)).toEqual([]);
  } finally {
    await off.stop();
  }
});
