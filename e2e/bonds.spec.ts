import { readFileSync } from 'node:fs';
import { expect, type Page, test } from '@playwright/test';
import { signUp } from './helpers';

/** Interest of one bond bought on the first day of sale, copied from the MF tables. */
const TABLES: { series: string; from: string; interest: number[] }[] = JSON.parse(
  readFileSync('apps/api/src/investments/fixtures/bond-tables.json', 'utf8'),
);
const addDays = (d: string, n: number) =>
  new Date(Date.parse(`${d}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
const today = () => new Date().toISOString().slice(0, 10);

/** Value of one bond on `day` from the published table, for a bond bought `late` days after the 1st. */
function tableValue(series: string, day: string, late = 0): number | null {
  const at = addDays(day, -late);
  for (const t of TABLES.filter((x) => x.series === series)) {
    const i = Math.round((Date.parse(at) - Date.parse(t.from)) / 86_400_000);
    if (i >= 0 && i < t.interest.length - 1) return Math.round((100 + t.interest[i]) * 100) / 100;
  }
  return null;
}

const IBKR_XML = {
  name: 'ibkr-sample.xml',
  mimeType: 'text/xml',
  buffer: readFileSync('samples/ibkr-sample.xml'),
};
const IBKR_CSV = {
  name: 'ibkr-sample.csv',
  mimeType: 'text/csv',
  buffer: readFileSync('samples/ibkr-sample.csv'),
};

const portfolio = async (page: Page) => (await page.request.get('/api/investments/portfolio')).json();

async function bondAccount(page: Page): Promise<number> {
  const res = await page.request.post('/api/investments/accounts', {
    data: { name: 'Obligacje', broker: 'pko', wrapper: 'regular' },
  });
  expect(res.ok()).toBe(true);
  return (await res.json()).id;
}

test('EDO bought by hand is valued day by day as in the Ministry tables @phone', async ({ page }) => {
  await signUp(page);
  await bondAccount(page);
  await page.goto('/inwestycje');
  await page.getByRole('button', { name: 'Dodaj transakcję' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Rodzaj').selectOption({ label: 'Zakup obligacji skarbowych (EDO, COI)' });
  await dialog.getByLabel('Data').fill('2024-05-15');
  await dialog.getByLabel('Seria').fill('EDO0534');
  await dialog.getByLabel('Liczba obligacji').fill('30');
  await dialog.getByRole('button', { name: 'Dodaj' }).click();
  await expect(dialog).toBeHidden();

  await expect(page.getByRole('button', { name: 'Pokaż wykres: EDO0534, zakup 15.05.2024' })).toBeVisible();
  await expect(page.getByText('10-letnie, kapitalizacja roczna, wykup 15 maj 2034')).toBeVisible();

  const [bond] = (await portfolio(page)).holdings;
  expect(bond).toMatchObject({
    symbol: 'EDO0534@2024-05-15',
    quantity: 30,
    cost: 3000,
    priceSource: 'market',
  });
  const expected = tableValue('EDO0534', today(), 14);
  test.skip(expected === null, 'the fixture tables end before today');
  expect(bond.price).toBe(expected);
  expect(bond.value).toBeCloseTo(30 * expected!, 2);

  const series = await (await page.request.get('/api/investments/series')).json();
  expect(series.dates[0]).toBe('2024-05-15');
  expect(series.value[0]).toBe(3000);
  const day = series.dates.indexOf('2025-03-14');
  expect(series.value[day]).toBeCloseTo(30 * tableValue('EDO0534', '2025-03-14', 14)!, 2);
});

test('COI pays its yearly interest into the result and counts as bonds in the mix', async ({ page }) => {
  await signUp(page);
  const accountId = await bondAccount(page);
  const add = await page.request.post('/api/investments/operations', {
    data: {
      accountId,
      items: [{ type: 'buy', date: '2024-05-01', symbol: 'COI0528', quantity: 10 }],
    },
  });
  expect((await add.json()).rows[0].status).toBe('added');

  const p = await portfolio(page);
  const [coi] = p.holdings;
  expect(coi.bond).toMatchObject({ series: 'COI0528', maturity: '2028-05-01', periods: 4 });
  // Interest of the first year, 6.55 zł a bond, paid on 2025-05-01.
  expect(coi.income).toBeGreaterThanOrEqual(65.5);
  expect(p.totals.interest).toBe(0);
  const expected = tableValue('COI0528', today());
  if (expected !== null) expect(coi.price).toBe(expected);

  const mix = await (await page.request.get('/api/investments/mix')).json();
  expect(JSON.stringify(mix)).toContain('"bond"');
});

test('a bond outside its month of sale is refused with a reason', async ({ page }) => {
  await signUp(page);
  const accountId = await bondAccount(page);
  const res = await page.request.post('/api/investments/operations', {
    data: { accountId, items: [{ type: 'buy', date: '2024-06-03', symbol: 'EDO0534', quantity: 1 }] },
  });
  const out = await res.json();
  expect(out.saved).toBe(false);
  expect(out.rows[0].message).toContain('sprzedawano od 1.05.2024 do 31.05.2024');
});

test('an Interactive Brokers report is recognised by itself and a second upload adds nothing', async ({
  page,
}) => {
  await signUp(page);
  await page.goto('/import');
  await page.locator('input[type=file]').first().setInputFiles(IBKR_XML);
  await expect(page.getByText(/rachunek Interactive Brokers\./)).toBeVisible();

  const first = (await (await page.request.get('/api/imports')).json()).items[0];
  expect(first).toMatchObject({ adapter: 'ibkr' });
  expect(first.rowsNew).toBeGreaterThan(5);

  const again = await (
    await page.request.post('/api/imports/broker', { multipart: { file: IBKR_XML } })
  ).json();
  expect(again).toMatchObject({ adapter: 'ibkr', rowsNew: 0, rowsDup: first.rowsNew });
  const csv = await (
    await page.request.post('/api/imports/broker', { multipart: { file: IBKR_CSV } })
  ).json();
  expect(csv).toMatchObject({ adapter: 'ibkr', rowsNew: 0, accountId: again.accountId });

  const p = await portfolio(page);
  expect(p.accounts).toHaveLength(1);
  expect(p.accounts[0]).toMatchObject({ broker: 'ibkr', currency: 'PLN' });
  expect(p.holdings.map((h: { symbol: string }) => h.symbol)).toContain('AAPL.US');
});
