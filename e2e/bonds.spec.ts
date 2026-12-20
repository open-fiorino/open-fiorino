import { readFileSync } from 'node:fs';
import { expect, type Page, request, test } from '@playwright/test';
import { signUp, importBrokerFile } from './helpers';
import { ownServer } from './own-server';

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
  await page.goto('/investments/assets');
  await page.getByRole('button', { name: 'Dodaj transakcję' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Rodzaj').selectOption({ label: 'Zakup obligacji skarbowych' });
  await dialog.getByLabel('Data').fill('2024-05-15');
  await dialog.getByLabel('Seria').fill('EDO0534');
  await dialog.getByLabel('Liczba obligacji').fill('30');
  await dialog.getByRole('button', { name: 'Dodaj' }).click();
  await expect(dialog).toBeHidden();

  await expect(page.getByRole('link', { name: 'EDO0534, zakup 15.05.2024' })).toBeVisible();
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

test('bonds with monthly and quarterly interest say their period, and the page what they give today', async ({
  page,
}) => {
  await signUp(page);
  const accountId = await bondAccount(page);
  const month = today().slice(0, 7);
  test.skip(month > '2027-01', 'the rates in the file end with January 2027');
  const add = await page.request.post('/api/investments/operations', {
    data: {
      accountId,
      items: [
        { type: 'buy', date: '2026-05-31', symbol: 'ROR0527', quantity: 10 },
        { type: 'buy', date: '2026-12-01', symbol: 'OTS0327', quantity: 5 },
        { type: 'buy', date: '2024-05-31', symbol: 'ROS0530', quantity: 2 },
      ],
    },
  });
  expect((await add.json()).rows.map((r: { status: string }) => r.status)).toEqual([
    'added',
    'added',
    'added',
  ]);
  const { holdings } = await portfolio(page);
  const held = (series: string) =>
    holdings.find((h: { bond: { series: string } }) => h.bond.series === series);
  expect(held('ROR0527').bond).toMatchObject({ maturity: '2027-05-31', periods: 12, every: 1 });
  expect(held('ROR0527').income).toBeGreaterThan(0);
  expect(held('OTS0327')).toMatchObject({ price: 100, bond: { every: 3, early: { price: 100, fee: 0 } } });
  expect(held('ROS0530').bond.early.fee).toBe(0.7);

  await page.goto('/investments/assets');
  await expect(page.getByText(/% w miesiącu \d+ z 12/)).toBeVisible();
  await expect(page.getByText('2,00% w skali roku')).toBeVisible();
  await page.getByRole('link', { name: 'ROS0530, zakup 31.05.2024' }).click();
  await expect(page.getByText(/Wcześniejszy wykup dziś: .* w tym potrącona opłata 0,70\szł/)).toBeVisible();
});

test('with newer tables switched on a gap in the rates fills itself; without them nothing is asked', async () => {
  const price = async (env: Record<string, string>) => {
    const server = await ownServer(`bonds_${env['BOND_TABLES'] ?? 'off'}`, env);
    const r = await request.newContext({ baseURL: server.baseURL });
    try {
      await r.post('/api/auth/register', {
        data: { email: 'ola@example.com', password: 'zielony-rower-42', name: 'Ola' },
      });
      const { id } = await (
        await r.post('/api/investments/accounts', {
          data: { name: 'Obligacje', broker: 'pko', wrapper: 'regular' },
        })
      ).json();
      await r.post('/api/investments/operations', {
        // The Ministry's list has no table of its fourth year.
        data: { accountId: id, items: [{ type: 'buy', date: '2017-09-01', symbol: 'EDO0927', quantity: 1 }] },
      });
      const stored = () => server.sql('SELECT series, period, rate FROM bond_rates');
      const read = async () => (await (await r.get('/api/investments/portfolio')).json()).holdings[0].price;
      if (env['BOND_TABLES']) await expect.poll(stored).toHaveLength(1);
      return { price: await read(), stored: await stored() };
    } finally {
      await r.dispose();
      await server.stop();
    }
  };
  const off = await price({});
  expect(off.stored).toEqual([]);
  const on = await price({ BOND_TABLES: 'on' });
  expect(on.stored).toEqual([{ series: 'EDO0927', period: 4, rate: 3.5 }]);
  // The value stood still at the start of that year; now also the later years count.
  expect(on.price).toBeGreaterThan(off.price * 1.2);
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
  await importBrokerFile(page, IBKR_XML);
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
