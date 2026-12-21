import { type APIRequestContext, type Browser, expect, type Page, test } from '@playwright/test';
import { apiToken, joinHousehold, mcp, setLevel, signUp, sql, upload, xtbFile } from './helpers';

/**
 * Tickers and quotes are one table for the whole server. What a household says about them (another price source,
 * a name or an ISIN from a file, that it holds the share at all) never reaches a stranger.
 */

const PRIVATE_NAME = 'PREZENT DLA HANI';

/** A Bossa cash history with one purchase. */
const bossa = (name: string, isin: string) => ({
  name: 'historia.csv',
  mimeType: 'text/csv',
  buffer: Buffer.from(
    `data;tytuł operacji;papier;isin;ilość;cena;kwota\n05.01.2026;Kupno;${name};${isin};10;50,00;-500,00\n`,
  ),
});
const importFile = async (request: APIRequestContext, file: ReturnType<typeof bossa>) => {
  const r = await request.post('/api/imports/broker', { multipart: { file } });
  expect(r.ok()).toBe(true);
};

const json = async (request: APIRequestContext, path: string) => {
  const r = await request.get(`/api/${path}`);
  expect(r.status(), path).toBe(200);
  return r.json();
};

/** The only holding, once its prices have come. */
async function holding(request: APIRequestContext) {
  await expect
    .poll(async () => (await json(request, 'investments/portfolio')).syncing, { timeout: 20_000 })
    .toBe(false);
  const { holdings } = await json(request, 'investments/portfolio');
  expect(holdings).toHaveLength(1);
  return holdings[0];
}

async function people(browser: Browser, n: number): Promise<Page[]> {
  const pages = await Promise.all(Array.from({ length: n }, () => browser.newPage()));
  for (const p of pages) await signUp(p);
  return pages;
}

const buys = (symbol: string) =>
  xtbFile([['Stock purchase', symbol, '2024-01-02T10:00:00', -100, 'OPEN BUY 1 @ 100']]);

test('a changed price source changes only the household that changed it', async ({ browser }) => {
  const [a, b] = await people(browser, 2);
  for (const p of [a, b]) expect((await upload(p.request, buys('SHR.PL'))).ok()).toBe(true);
  const [mine, theirs] = [await holding(a.request), await holding(b.request)];
  expect(mine).toMatchObject({ value: theirs.value, priceSymbol: null, priceStatus: 'ok' });
  const chart = await json(b.request, 'investments/series');

  const point = async (priceSymbol: string | null) =>
    expect(
      (
        await a.request.patch(`/api/investments/instruments/${mine.instrumentId}`, { data: { priceSymbol } })
      ).status(),
    ).toBe(204);
  await point('SHR.DE');
  // The test source quotes .DE in euro, 4 zł each.
  const changed = await holding(a.request);
  expect(changed).toMatchObject({ symbol: 'SHR.PL', priceSymbol: 'SHR.DE', priceStatus: 'ok' });
  expect(changed.value).toBeCloseTo(4 * mine.value, 1);
  expect(await holding(b.request)).toEqual(theirs);
  expect(await json(b.request, 'investments/series')).toEqual(chart);

  await point('BRAK.WA');
  expect((await holding(a.request)).priceStatus).toBe('missing');
  expect(await holding(b.request)).toEqual(theirs);

  await point(null);
  expect(await holding(a.request)).toEqual(mine);
});

test('a name from a file is seen at home and in no answer to a stranger', async ({ browser, baseURL }) => {
  const [a, b] = await people(browser, 2);
  await importFile(a.request, bossa(PRIVATE_NAME, 'PLPKN0000018'));
  expect(await holding(a.request)).toMatchObject({ symbol: 'PKN.PL', name: PRIVATE_NAME });
  expect((await json(a.request, 'search?q=hani')).instruments).toHaveLength(1);

  expect((await upload(b.request, buys('PKN.PL'))).ok()).toBe(true);
  expect(
    (await b.request.put('/api/investments/benchmark', { data: { priceSymbol: 'PKN.WA' } })).status(),
  ).toBe(204);
  await holding(b.request);
  const answers = [
    'investments/portfolio',
    'investments/operations',
    'investments/operations?q=PREZENT',
    'investments/series',
    'investments/mix',
    'investments/income',
    'search?q=PKN',
    'search?q=hani',
    'account/export',
  ];
  for (const path of answers) expect(JSON.stringify(await json(b.request, path)), path).not.toContain('HANI');
  expect((await json(b.request, 'search?q=PKN')).instruments).toHaveLength(1);
  expect((await json(b.request, 'investments/operations?q=PREZENT')).total).toBe(0);

  const { client, call } = await mcp(baseURL!, await apiToken(b.request));
  for (const [tool, args] of [
    ['get_portfolio', {}],
    ['list_transactions', {}],
    ['find_instrument', { query: 'PKN' }],
  ] as const) {
    const answer = await call(tool, args);
    expect(answer.error, tool).toBe(false);
    expect(JSON.stringify(answer.data), tool).not.toContain('HANI');
  }
  await client.close();
});

test('a member without access to the account does not download the names of its shares', async ({
  browser,
}) => {
  const [a, b] = await people(browser, 2);
  await importFile(a.request, bossa(PRIVATE_NAME, 'PLPKN0000018'));
  const me = await json(a.request, 'auth/me');
  const id = await joinHousehold(b, me.householdId, 'importer');
  const [account] = await sql<{ id: number }>('SELECT id FROM broker_accounts WHERE household_id = $1', [
    me.householdId,
  ]);
  await setLevel(id, 'broker', account.id, 'hidden');

  expect(JSON.stringify(await json(b.request, 'account/export'))).not.toContain('HANI');
  expect(JSON.stringify(await json(a.request, 'account/export'))).toContain('HANI');
});

test('a file of a stranger does not decide what an ISIN means', async ({ browser }) => {
  const [before, stranger, after] = await people(browser, 3);
  await importFile(before.request, bossa('FIRMA ABC', 'PLNIEZN00014'));
  await importFile(stranger.request, bossa('ABC0628', 'PLNIEZN00014'));
  await importFile(after.request, bossa('FIRMA ABC', 'PLNIEZN00014'));

  expect((await holding(stranger.request)).symbol).toBe('ABC0628.PL');
  const [one, two] = [await holding(before.request), await holding(after.request)];
  expect(one.symbol).toBe('FIRMAABC.PL');
  expect(two).toEqual({ ...one, accountId: two.accountId });
});

test('typing a symbol does not tell whether a stranger holds it', async ({ browser, baseURL }) => {
  const [a, b] = await people(browser, 2);
  const symbol = 'RARE.QQ';
  const items = [{ type: 'buy', date: '2024-01-02', symbol, quantity: 1, price: 10, amount: 10 }];
  const account = async (p: Page) =>
    (
      await (
        await p.request.post('/api/investments/accounts', {
          data: { name: 'Konto', broker: 'other', wrapper: 'regular' },
        })
      ).json()
    ).id as number;
  const accountId = await account(b);
  const { client, call } = await mcp(baseURL!, await apiToken(b.request));
  const ask = async () => [
    await (await b.request.post('/api/investments/operations', { data: { accountId, items } })).json(),
    await call('add_transactions', { accountId, transactions: items, dryRun: true }),
    await call('add_transactions', { accountId, transactions: items, dryRun: false }),
  ];
  const before = await ask();
  expect(before[0]).toMatchObject({ saved: false });
  expect((await upload(a.request, buys(symbol))).ok()).toBe(true);
  expect(await ask()).toEqual(before);
  await client.close();

  const own = await a.request.post('/api/investments/operations', {
    data: { accountId: await account(a), items },
  });
  expect(await own.json()).toMatchObject({ saved: true });
});

test('files with the same shares, saved at the same moment by many homes, all go in', async ({ browser }) => {
  const homes = await people(browser, 6);
  const symbols = Array.from({ length: 40 }, (_, i) => `MANY${i}.PL`);
  const file = (order: string[]) =>
    xtbFile(order.map((s) => ['Stock purchase', s, '2024-01-02T10:00:00', -100, 'OPEN BUY 1 @ 100']));
  const saved = await Promise.all(
    homes.map((p, i) => upload(p.request, file(i % 2 ? symbols : symbols.toReversed()))),
  );
  expect(saved.map((r) => r.status())).toEqual(homes.map(() => 201));
});
