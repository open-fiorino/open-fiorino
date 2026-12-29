import { expect, type Page } from '@playwright/test';
import { addDays, addMonths } from '../apps/api/src/common/dates';
import { joinHousehold, noSidewaysScroll, setLevel, signUp, sql, upload, xtbFile } from './helpers';
import { call } from './home';
import { onDay } from './on-day';

/** The rules of PIT-38 are checked up to 2026 (apps/api/src/tax), and the estimate counts on the year of the day. */
const today = '2026-12-20';
const test = onDay(today);

/**
 * On the test server PZU.PL pays 5 zł every 10 June, DIV….PL 2 zł the same day at an approximate amount, and DIV….US
 * 0.50 USD every quarter.
 */
const year = Number(today.slice(0, 4));
/** The newest 10 June at least 60 days ago. */
const june = addDays(`${year}-06-10`, 60) <= today ? `${year}-06-10` : `${year - 1}-06-10`;
const before = addDays(june, -90);

type Rows = Parameters<typeof xtbFile>[0];
const buy = (symbol: string, day: string, n = 10): Rows[number] => [
  'Stock purchase',
  symbol,
  `${day}T10:00:00`,
  -100 * n,
  `OPEN BUY ${n} @ 100.00`,
];
async function importXtb(page: Page, rows: Rows, account?: string) {
  const r = await upload(page.request, xtbFile(rows, account));
  expect(r.ok(), await r.text()).toBe(true);
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
  return (await r.json()) as { accountId: number; replacedManual: number };
}
interface Overview {
  missing: {
    accountId: number;
    instrumentId: number;
    symbol: string;
    date: string;
    quantity: number;
    total: number;
    amount: number | null;
    approximate: boolean;
  }[];
  estimate: {
    total: number;
    items: { symbol: string; total: number; approximate: boolean }[];
    unknown: string[];
  };
}
const overview = (page: Page) => call<Overview>(page.request, 'GET', '/api/investments/dividends');

test('a missing dividend is added from the card, and the same one in a file later leaves one @phone', async ({
  page,
}) => {
  await signUp(page);
  await importXtb(page, [buy('PZU.PL', before)]);
  expect((await overview(page)).missing).toMatchObject([
    { symbol: 'PZU.PL', date: june, quantity: 10, total: 50, amount: 50, approximate: false },
  ]);
  await page.goto('/investments/income');
  const card = page.getByTestId('missing-dividends');
  await expect(card.getByRole('listitem')).toContainText(/PZU.*50,00\szł/);
  await noSidewaysScroll(page);
  await card.getByRole('button', { name: /^Dodaj dywidendę: / }).click();
  const dialog = page.getByRole('dialog', { name: 'Dodaj transakcję' });
  await expect(dialog.getByText('Sprawdź dzień i kwotę', { exact: false })).toBeVisible();
  await expect(dialog.getByLabel('Symbol spółki lub funduszu')).toHaveValue('PZU.PL');
  await expect(dialog.getByLabel('Data')).toHaveValue(june);
  await expect(dialog.getByLabel(/^Kwota/)).toHaveValue('50');
  await dialog.getByLabel('Data').fill(addDays(june, 20));
  await dialog.getByRole('button', { name: 'Dodaj', exact: true }).click();
  await expect(dialog).toBeHidden();
  await expect(card).toHaveCount(0);

  // The file has it five days later and after tax.
  const { replacedManual } = await importXtb(page, [
    buy('PZU.PL', before),
    ['Dividend', 'PZU.PL', `${addDays(june, 25)}T08:00:00`, 40.5, 'PZU.PL PLN 4.0500/ SHR'],
  ]);
  expect(replacedManual).toBe(1);
  const payouts = await call<{ items: { gross: number; date: string }[] }>(
    page.request,
    'GET',
    '/api/investments/income?kind=dividend',
  );
  expect(payouts.items).toMatchObject([{ gross: 40.5, date: addDays(june, 25) }]);
  expect((await overview(page)).missing).toEqual([]);
});

test('what was not received stays hidden, and an approximate amount is left to be typed', async ({
  page,
}) => {
  await signUp(page);
  await importXtb(page, [buy('PZU.PL', before), buy('DIVX.PL', before)]);
  await page.goto('/investments/income');
  const card = page.getByTestId('missing-dividends');
  await expect(card.getByRole('listitem')).toHaveCount(2);
  await card.getByRole('button', { name: /^Nie otrzymano dywidendy: PZU/ }).click();
  await expect(card.getByRole('listitem')).toHaveCount(1);
  await page.reload();
  await expect(card.getByRole('listitem')).toHaveCount(1);
  await expect(card.getByRole('listitem')).toContainText('kwota przybliżona');
  await card.getByRole('button', { name: /^Dodaj dywidendę: / }).click();
  const dialog = page.getByRole('dialog', { name: 'Dodaj transakcję' });
  await expect(dialog.getByText('Wpisz kwotę z wyciągu', { exact: false })).toBeVisible();
  await expect(dialog.getByLabel(/^Kwota/)).toHaveValue('');
  // Closed without saving, the next transaction starts empty.
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await page.goto('/investments');
});

test('the estimate repeats the last 12 months for the shares held now, and enters no result', async ({
  page,
}) => {
  await signUp(page);
  await importXtb(page, [
    buy('PZU.PL', before, 3),
    // Bought yesterday: what it paid before counts too, as for everybody who has it.
    buy('DIVA.PL', addDays(today, -1), 4),
    ['Stock purchase', 'DIVQ.US', `${before}T10:00:00`, -4000, 'OPEN BUY 10 @ 100.00'],
    buy('BRAKDANYCH.PL', before, 1),
    buy('CDR.PL', before, 1),
  ]);
  const { estimate } = await overview(page);
  const quarters = ['03', '06', '09', '12']
    .flatMap((m) => [`${year - 1}-${m}-10`, `${year}-${m}-10`])
    .filter((d) => d > addMonths(today, -12) && d <= today).length;
  expect(quarters).toBe(4);
  // A dollar is 4 zł at the test rate.
  expect(estimate.items.map((i) => [i.symbol, i.total, i.approximate])).toEqual([
    ['DIVQ.US', 10 * 0.5 * quarters * 4, false],
    ['PZU.PL', 15, false],
    ['DIVA.PL', 8, true],
  ]);
  expect(estimate.total).toBe(103);
  expect(estimate.unknown).toHaveLength(1);

  await page.goto('/investments/income');
  const card = page.getByTestId('next-dividends');
  await expect(card).toContainText(/103,00\szł/);
  await expect(card).toContainText('Mogą je zmienić albo nie wypłacić wcale.');
  await expect(card).toContainText('kwota przybliżona');
  await expect(card).toContainText('Bez danych o dywidendach (1)');
  const portfolio = await call<{ totals: { income: number } }>(
    page.request,
    'GET',
    '/api/investments/portfolio',
  );
  expect(portfolio.totals.income).toBe(0);
  const pit = await call<object>(page.request, 'GET', `/api/tax/pit38/${year}`);
  expect(JSON.stringify(pit)).not.toMatch(/PZU|DIVQ/);
});

test('only a person who may change the account gets suggestions, and older dividends tell nothing', async ({
  browser,
  page,
}) => {
  // Somebody else has had the share for years, so its dividends are stored from long ago.
  const early = await browser.newPage();
  await signUp(early);
  await importXtb(early, [buy('PZU.PL', `${year - 5}-01-05`)]);
  expect((await overview(early)).missing.length).toBeGreaterThan(3);

  await signUp(page);
  const { accountId } = await importXtb(page, [buy('PZU.PL', before)]);
  const mine = await overview(page);
  expect(mine.missing.map((m) => m.date)).toEqual([june]);
  const { householdId } = await call<{ householdId: number }>(page.request, 'GET', '/api/auth/me');
  const viewer = await browser.newPage();
  await signUp(viewer);
  const id = await joinHousehold(viewer, householdId, 'viewer');
  const seen = await overview(viewer);
  expect(seen.missing).toEqual([]);
  expect(seen.estimate).toEqual(mine.estimate);
  const body = { accountId, instrumentId: mine.missing[0]!.instrumentId, date: june };
  expect((await viewer.request.post('/api/investments/dividends/skip', { data: body })).status()).toBe(403);
  expect((await early.request.post('/api/investments/dividends/skip', { data: body })).status()).toBe(404);
  await setLevel(id, 'broker', accountId, 'hidden');
  expect((await overview(viewer)).estimate.items).toEqual([]);
  expect((await overview(page)).missing).toHaveLength(1);
});

test('a failed fetch keeps what is stored; a share from before the upgrade is read again once', async ({
  page,
}) => {
  await signUp(page);
  const letters = Math.random()
    .toString(36)
    .replace(/[^a-z]/g, '')
    .toUpperCase()
    .slice(0, 6);
  const [down, old] = [`AWARIA${letters}.PL`, `DIV${letters}.PL`];
  await upload(page.request, xtbFile([buy(down, before), buy(old, before)]));
  const state = async (symbol: string) => {
    const [row] = await sql<{
      id: string;
      status: string;
      synced: string | null;
      paid: string;
      closes: string;
    }>(
      `SELECT i.id, i.price_status AS status, i.synced_at::text AS synced,
              (SELECT count(*) FROM dividends WHERE instrument_id = i.id) AS paid,
              (SELECT count(*) FROM prices WHERE instrument_id = i.id) AS closes
       FROM instruments i WHERE symbol = $1`,
      [symbol],
    );
    return row!;
  };
  await expect
    .poll(async () => [(await state(down)).status, (await state(old)).status])
    .toEqual(['error', 'ok']);
  const { id } = await state(down);
  await sql('INSERT INTO dividends VALUES ($1, $2, 1)', [id, june]);
  await sql('INSERT INTO prices VALUES ($1, $2, 90)', [id, june]);
  // As the upgrade leaves a share: with its prices, without dividends and to be read again.
  await sql('DELETE FROM dividends WHERE instrument_id = $1', [(await state(old)).id]);
  await sql('UPDATE instruments SET synced_at = NULL WHERE symbol = ANY($1::text[])', [[down, old]]);
  const pass = (n: number) => upload(page.request, xtbFile([buy(`CDR.PL`, addDays(before, n))], `77${n}`));
  await pass(1);
  await expect.poll(async () => Number((await state(old)).paid)).toBeGreaterThan(0);
  await expect.poll(async () => (await state(down)).synced).not.toBeNull();
  expect(await state(down)).toMatchObject({ status: 'error', paid: '1', closes: '1' });
  const { synced } = await state(old);
  await pass(2);
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
  expect((await state(old)).synced).toBe(synced);
});

test('all certain missing dividends are added at once, and one undo leaves the operations as before @phone', async ({
  page,
}) => {
  await signUp(page);
  await importXtb(page, [buy('PZU.PL', before), buy('DIVX.PL', before)]);
  await importXtb(page, [buy('PZU.PL', before, 3)], '2000002');
  const operations = () => call<{ total: number }>(page.request, 'GET', '/api/investments/operations');
  const earlier = await operations();
  await page.goto('/investments/income');
  const card = page.getByTestId('missing-dividends');
  await expect(card.getByRole('listitem')).toHaveCount(3);
  await card.getByRole('button', { name: 'Dodaj wszystkie (2)' }).click();
  await expect(page.getByText('Dodane dywidendy: 2.')).toBeVisible();
  // The one with an approximate amount waits for the amount from the statement.
  await expect(card.getByRole('listitem')).toHaveCount(1);
  expect((await operations()).total).toBe(earlier.total + 2);
  await noSidewaysScroll(page);
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(card.getByRole('listitem')).toHaveCount(3);
  expect(await operations()).toEqual(earlier);
});

test('the rate of a dividend in a foreign currency says an empty field takes the NBP average', async ({
  page,
}) => {
  await signUp(page);
  const res = await page.request.post('/api/investments/accounts', {
    data: { name: 'Akcje', broker: 'xtb', wrapper: 'regular' },
  });
  expect(res.ok(), await res.text()).toBe(true);
  await page.goto('/investments/assets');
  await page.getByRole('button', { name: 'Dodaj transakcję' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Rodzaj').selectOption({ label: 'Dywidenda' });
  await dialog.getByLabel('Waluta ceny').selectOption('USD');
  await expect(dialog.getByText('PLN za 1 USD. Puste pole: średni kurs NBP z dnia operacji')).toBeVisible();
  await expect(dialog.getByText(/IKZE/)).toHaveCount(0);
});
