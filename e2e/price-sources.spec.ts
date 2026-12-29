import { readdirSync, readFileSync } from 'node:fs';
import { type APIRequestContext, type Browser, expect, test } from '@playwright/test';
import type pg from 'pg';
import { FakeEodhd } from '../apps/api/src/testing/eodhd-server';
import { joinHousehold, noSidewaysScroll, signUp } from './helpers';
import { ownServer } from './own-server';

const PASSWORD = 'correct-horse';
const KEY = 'TAJNYKLUCZ-0123456789';
type Server = Awaited<ReturnType<typeof ownServer>>;
type Holding = {
  instrumentId: number;
  symbol: string;
  price: number;
  value: number;
  priceSource: string;
  priceStatus: string;
  quotedBy: string | null;
};
interface Portfolio {
  syncing: boolean;
  prices: { source: string; name: string };
  holdings: Holding[];
}

const portfolio = async (r: APIRequestContext): Promise<Portfolio> =>
  (await r.get('/api/investments/portfolio')).json();
const settled = async (r: APIRequestContext) => {
  await expect.poll(async () => (await portfolio(r)).syncing, { timeout: 15_000 }).toBe(false);
  return portfolio(r);
};
const day = (back: number) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);
/** A working day at least `back` days ago: charts have no weekends. */
const workday = (back: number): string => {
  const at = day(back);
  return new Date(at).getUTCDay() % 6 ? at : workday(back + 1);
};
/** Ten shares of each symbol bought at 100; `date` makes operations of one symbol differ. */
async function buy(r: APIRequestContext, symbols: string[], date = day(800)) {
  const { accounts } = (await portfolio(r)) as unknown as { accounts: { id: number }[] };
  const accountId =
    accounts[0]?.id ??
    (await (await r.post('/api/investments/accounts', { data: { name: 'Makler', broker: 'other' } })).json())
      .id;
  const made = await r.post('/api/investments/operations', {
    data: {
      accountId,
      items: symbols.map((symbol) => ({
        type: 'buy',
        symbol,
        date,
        quantity: 10,
        price: 100,
        priceCurrency: 'PLN',
      })),
      allowDuplicates: true,
    },
  });
  expect(made.ok(), await made.text()).toBe(true);
}
async function person(browser: Browser, server: Server) {
  const page = await (await browser.newContext({ baseURL: server.baseURL })).newPage();
  const made = await page.request.post('/api/auth/register', {
    data: { email: `p${Math.random()}@example.com`, password: PASSWORD, name: 'Ola' },
  });
  expect(made.ok()).toBe(true);
  return page;
}
const fact = async (server: Server) =>
  (await server.sql<{ value: string }>(`SELECT value FROM server_facts WHERE name = 'price_source'`))[0]
    ?.value;

test('a server from before the choice keeps Yahoo and its prices, a new one asks nobody', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const DIR = 'apps/api/migrations';
  const before = readdirSync(DIR)
    .filter((f) => f.endsWith('.sql') && f < '202612252000')
    .sort();
  const earlier = async (db: pg.Client) => {
    await db.query('CREATE TABLE migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())');
    for (const f of before) {
      await db.query(readFileSync(`${DIR}/${f}`, 'utf8'));
      await db.query('INSERT INTO migrations (name) VALUES ($1)', [f]);
    }
    await db.query(`
      INSERT INTO households (name) VALUES ('Dawny dom');
      INSERT INTO users (email, name, household_id, role) SELECT 'ola@example.com', 'Ola', id, 'owner' FROM households;
      INSERT INTO broker_accounts (household_id, user_id, broker, number, name, currency)
        SELECT household_id, id, 'other', '1', 'Makler', 'PLN' FROM users;
      INSERT INTO instruments (symbol, name, currency, yahoo_symbol, price_status, prices_from, synced_at) VALUES
        ('STARA.PL', 'Stara', 'PLN', NULL, 'ok', '2000-01-01', now()),
        ('=INNA.WA', '=INNA.WA', 'PLN', 'INNA.WA', 'ok', '2000-01-01', now());
      INSERT INTO prices SELECT id, '2026-12-01', 77 FROM instruments WHERE symbol IN ('STARA.PL', '=INNA.WA');
      INSERT INTO broker_ops (account_id, instrument_id, source, external_id, type, time, quantity, price, amount)
        SELECT a.id, i.id, 'manual', i.symbol, 'buy', '2026-11-02', 1, 70, -70 FROM broker_accounts a, instruments i
        WHERE i.symbol = 'STARA.PL';`);
  };
  const old = await ownServer('oldprices', { PRICE_SOURCE: '' }, earlier);
  const fresh = await ownServer('newprices', { PRICE_SOURCE: '' });
  try {
    expect([await fact(old), await fact(fresh)]).toEqual(['yahoo', 'off']);
    expect(old.lines.join('\n')).toContain('Yahoo Finance, whose terms do not allow');
    expect(
      await old.sql(
        `SELECT i.symbol, i.symbol_of AS of, i.price_source AS source, p.close FROM instruments i
         JOIN prices p ON p.instrument_id = i.id AND p.date = '2026-12-01' WHERE p.close = 77 ORDER BY 1`,
      ),
    ).toEqual([
      { symbol: '=INNA.WA', of: 'yahoo', source: 'yahoo', close: 77 },
      { symbol: 'STARA.PL', of: null, source: 'yahoo', close: 77 },
    ]);

    const page = await person(browser, fresh);
    await buy(page.request, ['CDR.PL', 'PZU.PL']);
    const p = await settled(page.request);
    expect(p.prices).toEqual({ source: 'off', name: '' });
    expect(p.holdings.map((h) => [h.price, h.priceSource, h.priceStatus])).toEqual([
      [100, 'traded', 'off'],
      [100, 'traded', 'off'],
    ]);
    expect(
      await fresh.sql(`SELECT 1 FROM prices WHERE instrument_id IN (SELECT instrument_id FROM broker_ops)`),
    ).toEqual([]);
    const id = p.holdings[0]!.instrumentId;
    const symbol = await page.request.patch(`/api/investments/instruments/${id}`, {
      data: { priceSymbol: 'X.WA' },
    });
    expect(symbol.status()).toBe(409);

    // The setting wins over what the database says, in both.
    await fresh.halt();
    await fresh.resume({ PRICE_SOURCE: 'yahoo' });
    await expect
      .poll(async () => (await portfolio(page.request)).holdings.map((h) => h.quotedBy), { timeout: 15_000 })
      .toEqual(['Yahoo Finance', 'Yahoo Finance']);
    await old.halt();
    await old.resume({ PRICE_SOURCE: 'off' });
    expect(old.lines.at(-1) + old.lines.join('\n')).toContain('share prices are off');
    expect(await old.sql(`SELECT 1 FROM prices WHERE close = 77`)).toHaveLength(2);

    for (const [env, said] of [
      [{ PRICE_SOURCE: 'stooq' }, 'PRICE_SOURCE is "stooq"'],
      [{ PRICE_SOURCE: 'eodhd' }, 'set PRICE_API_KEY'],
    ] as const) {
      await old.halt();
      expect(await old.refused(env)).toMatchObject({ code: 1, said: expect.stringContaining(said) });
      await old.resume();
    }
  } finally {
    await old.stop();
    await fresh.stop();
  }
});

test('a source with a key: limits, a short history and another source lose no stored price', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const eodhd = new FakeEodhd();
  await eodhd.start();
  const server = await ownServer('eodhd');
  const env = { PRICE_SOURCE: 'eodhd', PRICE_API_KEY: KEY, FAKE_PRICES: eodhd.url };
  const days = async (symbol: string) =>
    server.sql<{ n: number; first: string; source: string }>(
      `SELECT count(*)::int AS n, min(date)::text AS first, i.price_source AS source FROM prices p
       JOIN instruments i ON i.id = p.instrument_id WHERE i.symbol = $1 GROUP BY 3`,
      [symbol],
    );
  try {
    const page = await person(browser, server);
    const r = page.request;
    await buy(r, ['AAA.PL', 'BBB.PL', 'CCC.PL']);
    await settled(r);
    const [stored] = await days('AAA.PL');
    expect(stored).toMatchObject({ source: 'yahoo' });
    await server.halt();

    // A year of history alone, and calls for one share and a half.
    eodhd.days = 365;
    eodhd.left = 6;
    await server.resume(env);
    const by = async () =>
      (
        await server.sql<{ source: string }>(
          `SELECT price_source AS source FROM instruments WHERE symbol IN ('AAA.PL', 'BBB.PL', 'CCC.PL') ORDER BY symbol`,
        )
      ).map((x) => x.source);
    await expect.poll(() => eodhd.left).toBe(0);
    await expect
      .poll(() => server.lines.join('\n'))
      .toContain('the calls of the day are used up; asked again after');
    expect((await by()).filter((x) => x === 'eodhd').length).toBeLessThan(3);
    for (const s of ['AAA.PL', 'BBB.PL', 'CCC.PL']) expect((await days(s))[0]!.first, s).toBe(stored!.first);
    // The rest wait without a word of prices on their way, and nobody is asked again before the day ends.
    await expect.poll(async () => (await portfolio(r)).syncing).toBe(false);
    const waiting = await portfolio(r);
    expect(waiting.holdings.every((h) => h.priceSource === 'market')).toBe(true);
    const asked = eodhd.asked.length;
    await buy(r, ['DDD.PL']);
    await expect
      .poll(async () => (await portfolio(r)).holdings.find((h) => h.symbol === 'DDD.PL')!.priceStatus)
      .toBe('waiting');
    expect(eodhd.asked).toHaveLength(asked);

    // The limit renews: the rest come, and the older days stay from the source before.
    eodhd.left = Infinity;
    eodhd.outOfPlan.add('EEE.WAR');
    eodhd.unknown.add('FFF.WAR');
    await server.restart();
    await expect.poll(by, { timeout: 15_000 }).toEqual(['eodhd', 'eodhd', 'eodhd']);
    const [after] = await days('AAA.PL');
    expect(after!.first).toBe(stored!.first);
    expect(after!.n).toBeGreaterThanOrEqual(stored!.n);
    const newest = (await settled(r)).holdings.find((h) => h.symbol === 'AAA.PL')!;
    expect(newest).toMatchObject({ price: 50, quotedBy: 'EODHD' });

    // What the plan does not cover and what nobody knows are marked, and not asked about at every pass.
    await buy(r, ['EEE.PL', 'FFF.PL']);
    await expect
      .poll(async () =>
        (await portfolio(r)).holdings
          .filter((h) => /EEE|FFF/.test(h.symbol))
          .map((h) => `${h.symbol} ${h.priceStatus}`)
          .sort(),
      )
      .toEqual(['EEE.PL plan', 'FFF.PL missing']);
    const before = eodhd.asked.length;
    await buy(r, ['AAA.PL']);
    await settled(r);
    await page.waitForTimeout(500);
    // Nothing is a day old yet.
    expect(eodhd.asked).toHaveLength(before);
    await server.sql(
      `UPDATE instruments SET synced_at = now() - interval '25 hours' WHERE symbol = 'AAA.PL'`,
    );
    await buy(r, ['AAA.PL']);
    await expect.poll(() => eodhd.asked.slice(before)).toEqual([`eod/AAA.WAR ${day(0)}`]);

    // A symbol picked by hand while one source was in use follows to the other.
    const id = newest.instrumentId;
    expect(
      (await r.patch(`/api/investments/instruments/${id}`, { data: { priceSymbol: 'GGG.WAR' } })).status(),
    ).toBe(204);
    await expect.poll(() => eodhd.asked.at(-1)).toContain('GGG');
    await settled(r);
    await server.halt();
    await server.resume({ PRICE_SOURCE: 'yahoo', FAKE_PRICES: '1' });
    await expect
      .poll(
        async () =>
          (
            await server.sql<{ source: string }>(
              `SELECT price_source AS source FROM instruments WHERE symbol LIKE '=eodhd:%'`,
            )
          )[0]?.source,
        { timeout: 15_000 },
      )
      .toBe('yahoo');

    // The key is nowhere: not in the log, an answer, the export or the database.
    expect([...eodhd.keys]).toEqual([KEY]);
    const file = await (await r.get('/api/account/export')).text();
    const shown = await (await r.get('/api/investments/portfolio')).text();
    const [{ all }] = await server.sql<{ all: string }>(
      `SELECT string_agg(t::text, ' ') AS all FROM (SELECT * FROM server_facts) t`,
    );
    for (const text of [server.lines.join('\n'), file, shown, all]) expect(text).not.toContain(KEY);
  } finally {
    await server.stop();
    await eodhd.stop();
  }
});

test('a price typed in, corrected and removed changes the value, for this home alone @phone', async ({
  page,
  browser,
}) => {
  // BRAK… is a share the invented source does not know.
  const code = `BRAK${Math.floor(Math.random() * 1e6)}`;
  const symbol = `${code}.PL`;
  await signUp(page);
  const r = page.request;
  const { householdId } = await (await r.get('/api/auth/me')).json();
  await buy(r, [symbol]);
  const share = async (q = r) => (await portfolio(q)).holdings.find((h) => h.symbol === symbol)!;
  await expect.poll(async () => (await share()).priceStatus).toBe('missing');
  const id = (await share()).instrumentId;

  await page.goto(`/investments/assets/${id}`);
  await page.getByRole('button', { name: 'Wpisz cenę' }).click();
  const dialog = page.getByRole('dialog', { name: /^Ceny: / });
  const type = async (price: string, date?: string) => {
    if (date) await dialog.getByLabel('Dzień').fill(date);
    await dialog.getByLabel('Cena za sztukę').fill(price);
    await dialog.getByRole('button', { name: 'Zapisz' }).click();
  };
  await type('120');
  await expect(dialog.getByText(/120,00/)).toBeVisible();
  await noSidewaysScroll(page);
  expect(await share()).toMatchObject({ price: 120, value: 1200, priceSource: 'typed', quotedBy: null });
  await dialog.getByRole('button', { name: /^Zmień cenę z/ }).click();
  // The old price fills the field first; typing before it lands would add to it.
  await expect(dialog.getByLabel('Cena za sztukę')).toHaveValue('120');
  await type('130');
  await expect(dialog.getByText(/130,00/)).toBeVisible();
  await expect(dialog.getByText(/120,00/)).toHaveCount(0);
  expect(await share()).toMatchObject({ value: 1300 });
  await expect(page.getByText('· wpisana ręcznie')).toBeAttached();

  // Alerts, the chart and the export count it.
  const alert = await r.post(`/api/investments/instruments/${id}/alerts`, {
    data: { direction: 'above', price: 140 },
  });
  expect(alert.ok(), await alert.text()).toBe(true);
  expect(
    (
      await r.put(`/api/investments/instruments/${id}/prices`, { data: { date: workday(3), price: 90 } })
    ).status(),
  ).toBe(204);
  const series = await (await r.get(`/api/investments/series?instrument=${id}`)).json();
  expect(series.value[series.dates.indexOf(workday(3))]).toBe(900);
  expect(series.value.at(-1)).toBe(1300);
  const file = await (await r.get('/api/account/export')).text();
  expect(file).toContain('typed_prices');

  // Not theirs: another home with the same share, and a person of this home who only looks.
  const other = await browser.newPage();
  await signUp(other);
  await buy(other.request, [symbol]);
  await expect.poll(async () => (await share(other.request)).priceStatus).toBe('missing');
  expect(await share(other.request)).toMatchObject({ value: 1000, priceSource: 'traded' });
  expect((await (await other.request.get(`/api/investments/instruments/${id}/prices`)).json()).items).toEqual(
    [],
  );
  const viewer = await browser.newPage();
  await signUp(viewer);
  await joinHousehold(viewer, householdId, 'viewer');
  const url = `/api/investments/instruments/${id}/prices`;
  expect((await viewer.request.put(url, { data: { date: day(0), price: 1 } })).status()).toBe(403);
  expect((await viewer.request.delete(`${url}/${day(0)}`)).status()).toBe(403);

  // Wrong ones are refused.
  for (const [data, status] of [
    [{ date: day(-2), price: 5 }, 400],
    [{ date: day(0), price: 0 }, 400],
    [{ date: 'wczoraj', price: 5 }, 400],
  ] as const)
    expect((await r.put(url, { data })).status(), JSON.stringify(data)).toBe(status);
  expect((await r.delete(`${url}/wczoraj`)).status()).toBe(404);
  expect(
    (
      await r.put('/api/investments/instruments/999999/prices', { data: { date: day(0), price: 5 } })
    ).status(),
  ).toBe(404);

  await page.reload();
  await page.getByRole('button', { name: 'Wpisz cenę' }).click();
  const removes = dialog.getByRole('button', { name: /^Usuń cenę z/ });
  // Each click waits for the list to lose a row, so the next one does not hit the row on its way out.
  for (let left = 2; left; left--) {
    await expect(removes).toHaveCount(left);
    await removes.first().click();
  }
  await expect(removes).toHaveCount(0);
  expect(await share()).toMatchObject({ value: 1000, priceSource: 'traded' });
});

test('without a source Investments say so once and lead to typing a price @phone', async ({
  browser,
  viewport,
}) => {
  const server = await ownServer(`offscreen_${viewport!.width}`, { PRICE_SOURCE: 'off' });
  try {
    const page = await person(browser, server);
    await page.setViewportSize(viewport!);
    await buy(page.request, ['CDR.PL', 'PZU.PL']);
    await settled(page.request);
    await page.goto('/investments/assets');
    await expect(page.getByText('Ten serwer nie pobiera kursów akcji.', { exact: false })).toHaveCount(1);
    await noSidewaysScroll(page);
    for (const name of ['CDR', 'PZU']) {
      await page.locator('tr', { hasText: name }).getByRole('button', { name: 'Wpisz cenę' }).click();
      const dialog = page.getByRole('dialog', { name: /^Ceny: / });
      // No symbol to pick where nobody is asked.
      await expect(dialog.getByText('Kurs z internetu')).toHaveCount(0);
      await dialog.getByLabel('Cena za sztukę').fill('110');
      await dialog.getByRole('button', { name: 'Zapisz' }).click();
      await expect(dialog.getByText(/110,00/)).toBeVisible();
      await page.keyboard.press('Escape');
    }
    await expect(page.getByText('Ten serwer nie pobiera kursów akcji.', { exact: false })).toHaveCount(0);
    await expect(page.getByText('bez notowań')).toHaveCount(0);
  } finally {
    await server.stop();
  }
});

test('a price is typed and a symbol changed under the new names; the button stands under the price @phone', async ({
  page,
}) => {
  // Without a quote of its own: on a weekday today's one would win over the typed price.
  const symbol = `BRAK${Math.floor(Math.random() * 1e6)}.PL`;
  await signUp(page);
  const r = page.request;
  await buy(r, [symbol]);
  const share = async () =>
    (await settled(r)).holdings.find((h) => h.symbol === symbol)! as Holding & { priceSymbol: string | null };
  await page.goto(`/investments/assets/${(await share()).instrumentId}`);
  const type = page.getByRole('button', { name: 'Wpisz cenę' });
  await expect(type).toBeVisible();
  const price = (await page.locator('.price strong').boundingBox())!;
  const button = (await type.boundingBox())!;
  expect(Math.abs(button.x - price.x)).toBeLessThanOrEqual(1);

  await type.click();
  const dialog = page.getByRole('dialog', { name: /^Ceny: / });
  await expect(dialog.getByRole('button', { name: 'Cena wpisana ręcznie' })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await dialog.getByLabel('Cena za sztukę').fill('120');
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(dialog.getByText(/120,00/)).toBeVisible();
  expect(await share()).toMatchObject({ price: 120, priceSource: 'typed' });

  await dialog.getByRole('button', { name: 'Kurs z internetu' }).click();
  await expect(dialog.getByText('Symbol w źródle')).toHaveCount(0);
  await dialog.getByLabel(/^Symbol w /).fill('ZMIANA.WA');
  await dialog.getByRole('button', { name: 'Zapisz i pobierz ceny' }).click();
  await expect(dialog).toBeHidden();
  expect((await share()).priceSymbol).toBe('ZMIANA.WA');
});
