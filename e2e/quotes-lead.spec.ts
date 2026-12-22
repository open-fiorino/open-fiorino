import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { addDays } from '../apps/api/src/common/dates';
import { signUp, sql, upload, xtbFile } from './helpers';
import { call } from './home';
import { ownServer } from './own-server';

/** How far back the quotes of a share go must not tell when somebody else on the server bought it. */
const BOUGHT = '2025-03-12';
const letters = () =>
  Math.random()
    .toString(36)
    .replace(/[^a-z]/g, '')
    .toUpperCase()
    .slice(0, 7);

async function buy(page: Page, symbol: string, day: string) {
  await signUp(page);
  const file = xtbFile([['Stock purchase', `${symbol}.US`, `${day}T10:00:00`, -1000, 'OPEN BUY 10 @ 100']]);
  expect((await upload(page.request, file)).ok()).toBe(true);
  await synced(page.request);
}
const synced = (r: APIRequestContext) =>
  expect.poll(async () => (await (await r.get('/api/investments/portfolio')).json()).syncing).toBe(false);

test('charts start 45 days before the own purchase, whoever else bought the share earlier', async ({
  browser,
  page,
}) => {
  const symbol = `QL${letters()}`;
  await buy(page, symbol, BOUGHT);
  const r = page.request;
  const [i] = await sql<{ id: string }>('SELECT id FROM instruments WHERE symbol = $1', [`${symbol}.US`]);
  const { items } = await call<{ items: { id: number }[] }>(r, 'GET', '/api/investments/operations');
  type Prices = { prices: { date: string; close: number }[] };
  const charts = () =>
    Promise.all([
      call<Prices>(r, 'GET', `/api/investments/instruments/${i!.id}`),
      call<Prices>(r, 'GET', `/api/investments/operations/${items[0]!.id}`),
    ]);
  const before = await charts();
  for (const c of before) {
    expect(c.prices[0]!.date >= addDays(BOUGHT, -45)).toBe(true);
    expect(c.prices[0]!.date <= addDays(BOUGHT, -42)).toBe(true);
    // In zloty from the first day: the rates reach as far back as the quotes.
    expect(c.prices[0]!.close).toBeGreaterThan(200);
  }
  await buy(await browser.newPage(), symbol, '2023-01-10');
  expect(await charts()).toEqual(before);
});

test('a share stored with a shorter history is fetched again once', async () => {
  // Quotes are fetched in the background, which a busy machine slows down.
  const slow = expect.configure({ timeout: 20_000 });
  const server = await ownServer('lead');
  try {
    const post = (path: string, data: object, cookie = '') =>
      fetch(`${server.baseURL}/api/${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', cookie },
        body: JSON.stringify(data),
      });
    const joined = await post('auth/register', {
      email: 'a@example.com',
      password: 'correct-horse',
      name: 'A',
    });
    const cookie = joined.headers.get('set-cookie')!.split(';')[0]!;
    await post(
      'investments/operations',
      {
        newAccount: { name: 'M', broker: 'other' },
        items: [{ type: 'buy', symbol: 'OLD.PL', date: BOUGHT, quantity: 1, price: 100 }],
      },
      cookie,
    );
    const state = async () =>
      (
        await server.sql<{ from: string; synced: string; first: string }>(
          `SELECT prices_from::text AS "from", synced_at::text AS synced,
                  (SELECT min(date)::text FROM prices WHERE instrument_id = i.id) AS first
           FROM instruments i WHERE symbol = 'OLD.PL'`,
        )
      )[0];
    await slow.poll(async () => (await state())?.from).toBe(addDays(BOUGHT, -45));
    // As it was kept before: from the day of the purchase, with ten days of quotes before it.
    await server.sql(`UPDATE instruments SET prices_from = '${BOUGHT}' WHERE symbol = 'OLD.PL'`);
    await server.sql(`DELETE FROM prices WHERE date < '${addDays(BOUGHT, -10)}'`);
    // Any change of trades makes a pass.
    const pass = (symbol: string) =>
      post(
        'investments/operations',
        {
          newAccount: { name: symbol, broker: 'other' },
          items: [{ type: 'buy', symbol: `${symbol}.PL`, date: '2026-01-05', quantity: 1, price: 100 }],
        },
        cookie,
      );
    await pass('NEWA');
    await slow.poll(async () => (await state())?.from).toBe(addDays(BOUGHT, -45));
    const again = await state();
    expect(again!.first <= addDays(BOUGHT, -42)).toBe(true);
    await pass('NEWB');
    await slow
      .poll(
        async () =>
          (await server.sql(`SELECT 1 FROM instruments WHERE symbol = 'NEWB.PL' AND price_status = 'ok'`))
            .length,
      )
      .toBe(1);
    expect((await state())!.synced).toBe(again!.synced);
  } finally {
    await server.stop();
  }
});
