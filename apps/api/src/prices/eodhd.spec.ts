import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { chosenSource, sourceInUse } from './choice.js';
import { EodhdPrices } from './eodhd.js';
import type { Known } from './source.js';
import { YahooPrices } from './sources.js';

const KEY = 'TAJNYKLUCZ123';
const NOW = Date.parse('2026-12-10T15:00:00Z');
type Reply = unknown[] | { status: number; headers?: Record<string, string>; body?: string };
let asked: URL[];
let replies: Record<string, Reply>;

beforeEach(() => {
  asked = [];
  replies = {};
  vi.stubGlobal('fetch', async (url: URL) => {
    asked.push(url);
    const r = replies[url.pathname.replace('/api/', '')] ?? { status: 404, body: 'Symbol not found' };
    return Array.isArray(r)
      ? new Response(JSON.stringify(r))
      : new Response(r.body ?? '', { status: r.status, headers: r.headers });
  });
});
afterEach(() => vi.unstubAllGlobals());

const source = () => new EodhdPrices(KEY, undefined, () => NOW);
const row = (date: string, close: number) => ({
  date,
  open: 1,
  high: 1,
  low: 1,
  close,
  // Counts dividends too, so nothing may read it.
  adjusted_close: 0.001,
  volume: 5,
});
const about = (Code: string, Exchange: string, Currency: string, Type = 'Common Stock') => ({
  Code,
  Exchange,
  Name: `${Code} Przykład`,
  Type,
  Country: 'X',
  Currency,
  ISIN: null,
});
const paths = () => asked.map((u) => u.pathname.replace('/api/', ''));

describe('EODHD', () => {
  it('gives prices of shares after splits, with the name and the currency from the search', async () => {
    replies = {
      'eod/ABC.US': [row('2020-08-28', 400), row('2020-08-31', 101), row('2020-09-01', 102)],
      'splits/ABC.US': [{ date: '2020-08-31', split: '4.000000/1.000000' }],
      'div/ABC.US': [
        { date: '2020-08-07', value: 0.2, unadjustedValue: 0.8, currency: 'USD' },
        { date: '2020-08-07', value: 0.1, unadjustedValue: 0.4, currency: 'USD' },
      ],
      'search/ABC': [about('ABC', 'BA', 'ARS'), about('ABC', 'US', 'USD')],
    };
    expect(await source().history('ABC.US', '2020-08-01')).toEqual({
      source: 'eodhd',
      currency: 'USD',
      name: 'ABC Przykład',
      kind: 'stock',
      prices: [
        { date: '2020-08-28', close: 100 },
        { date: '2020-08-31', close: 101 },
        { date: '2020-09-01', close: 102 },
      ],
      splits: [{ date: '2020-08-31', ratio: 4 }],
      dividends: [{ date: '2020-08-07', amount: expect.closeTo(0.3) }],
    });
    expect(asked[0]!.searchParams.get('from')).toBe('2020-08-01');
    expect(asked.every((u) => u.searchParams.get('fmt') === 'json')).toBe(true);
  });

  it('gives the same history as Yahoo over a split', async () => {
    replies = {
      'eod/ABC.US': [row('2020-08-28', 400), row('2020-08-31', 101)],
      'splits/ABC.US': [{ date: '2020-08-31', split: '4.000000/1.000000' }],
      'div/ABC.US': [],
      'search/ABC': [about('ABC', 'US', 'USD')],
    };
    const ours = await source().history('ABC.US', '2020-08-01');
    const at = (d: string) => Date.parse(`${d}T14:30:00Z`) / 1000;
    vi.stubGlobal(
      'fetch',
      async () =>
        new Response(
          JSON.stringify({
            chart: {
              result: [
                {
                  meta: {
                    gmtoffset: -14_400,
                    currency: 'USD',
                    instrumentType: 'EQUITY',
                    longName: 'ABC Przykład',
                  },
                  timestamp: [at('2020-08-28'), at('2020-08-31')],
                  indicators: { quote: [{ close: [100, 101] }] },
                  events: { splits: { a: { date: at('2020-08-31'), numerator: 4, denominator: 1 } } },
                },
              ],
            },
          }),
        ),
    );
    const theirs = await new YahooPrices().history('ABC', '2020-08-01');
    expect({ ...ours, source: '' }).toEqual({ ...theirs, source: '' });
  });

  it('keeps pence apart from pounds: quotes in pence, dividends in pounds', async () => {
    replies = {
      'eod/BP.LSE': [row('2026-12-09', 450)],
      'splits/BP.LSE': [],
      'div/BP.LSE': [
        { date: '2026-11-05', value: 0.06, currency: 'GBP' },
        { date: '2026-08-05', value: 0.07, currency: 'USD' },
      ],
      'search/BP': [about('BP', 'LSE', 'GBX')],
    };
    expect(await source().history('BP.LSE', '2026-01-01')).toMatchObject({
      currency: 'GBp',
      prices: [{ close: 450 }],
      // One in dollars has no rate here, so it is left out.
      dividends: [{ date: '2026-11-05', amount: 6 }],
    });
  });

  const known: Known = {
    source: 'eodhd',
    from: '2020-01-01',
    last: { date: '2026-12-08', close: 50 },
    splits: [{ date: '2021-01-04', ratio: 2 }],
    currency: 'USD',
    eventsDue: false,
  };

  it('asks only for new days, and for splits once a week or after a jump', async () => {
    replies = {
      'eod/ABC.US': [row('2026-12-08', 50), row('2026-12-09', 51)],
      'splits/ABC.US': [
        { date: '2021-01-04', split: '2/1' },
        { date: '2026-12-09', split: '10/1' },
        { date: '2026-12-09', split: 'bez sensu' },
      ],
      'div/ABC.US': [],
    };
    const quiet = await source().history('ABC.US', '2020-02-01', null, known);
    expect(paths()).toEqual(['eod/ABC.US']);
    expect(asked[0]!.searchParams.get('from')).toBe('2026-12-08');
    expect(quiet).toMatchObject({ currency: 'USD', prices: [{ close: 50 }, { close: 51 }] });
    expect(quiet!.splits).toBeUndefined();

    asked = [];
    await source().history('ABC.US', '2020-02-01', null, { ...known, eventsDue: true });
    expect(paths()).toEqual(['eod/ABC.US', 'splits/ABC.US', 'div/ABC.US']);

    asked = [];
    replies['eod/ABC.US'] = [row('2026-12-08', 50), row('2026-12-09', 5.1)];
    const jumped = await source().history('ABC.US', '2020-02-01', null, known);
    expect(paths()).toEqual(['eod/ABC.US', 'splits/ABC.US', 'div/ABC.US']);
    expect(jumped!.prices).toEqual([
      { date: '2026-12-08', close: 5 },
      { date: '2026-12-09', close: 5.1 },
    ]);

    // Earlier days, or quotes of another source: the whole time again.
    for (const other of [{ from: '2020-03-01' }, { source: 'yahoo' }]) {
      asked = [];
      await source().history('ABC.US', '2020-02-01', null, { ...known, ...other });
      expect(asked[0]!.searchParams.get('from')).toBe('2020-02-01');
    }
    // A free day has no new quotes, which is no reason to call the share unknown.
    replies['eod/ABC.US'] = [];
    expect(await source().history('ABC.US', '2020-02-01', null, known)).toMatchObject({ prices: [] });
    expect(await source().history('ABC.US', '2020-02-01')).toBeNull();
  });

  it('tells an unknown share, a plan too low, a wrong key and both limits apart', async () => {
    const ask = async (status: number, headers?: Record<string, string>) => {
      replies = { 'eod/ABC.US': { status, headers, body: `no: ${KEY}` } };
      return source()
        .history('ABC.US', '2026-01-01')
        .catch((e: Error & { until?: number }) => ({
          kind: e.constructor.name,
          until: e.until,
          said: String(e),
        }));
    };
    expect(await ask(404)).toBeNull();
    expect(await ask(403)).toMatchObject({ kind: 'NotInPlan' });
    expect(await ask(402)).toMatchObject({ kind: 'Rest', until: Date.parse('2026-12-11T00:05:00Z') });
    expect(await ask(429, { 'retry-after': '30' })).toMatchObject({ kind: 'Rest', until: NOW + 30_000 });
    expect(await ask(401)).toMatchObject({ kind: 'Rest', until: NOW + 6 * 3_600_000 });
    expect(await ask(500)).toMatchObject({ kind: 'Error', said: 'Error: EODHD: HTTP 500' });
    // One question each: another try costs another call.
    asked = [];
    for (const status of [402, 429, 500]) await ask(status);
    expect(asked).toHaveLength(3);
    for (const status of [401, 402, 403, 429, 500])
      expect(JSON.stringify(await ask(status))).not.toContain(KEY);

    vi.stubGlobal('fetch', async (url: URL) => {
      throw new TypeError(`fetch failed: ${url}`);
    });
    const down = await source()
      .history('ABC.US', '2026-01-01')
      .catch((e: Error) => `${e} ${String(e.cause)}`);
    expect(down).toContain('EODHD: TypeError');
    expect(down).not.toContain(KEY);
    vi.stubGlobal('fetch', async () => new Response(`<html>${KEY}</html>`));
    await expect(source().history('ABC.US', '2026-01-01')).rejects.toThrow('an answer that is not a list');
  });

  it('finds shares and funds of markets the app knows, also by ISIN', async () => {
    replies = {
      'search/US0378331005': [
        about('AAPL', 'US', 'USD'),
        about('AAPL', 'BA', 'ARS'),
        about('BRK-B', 'US', 'USD'),
        about('X', 'XETRA', 'EUR', 'ETF'),
        about('IDX', 'US', 'USD', 'Index'),
      ],
    };
    expect((await source().search('US0378331005')).map((f) => f.symbol)).toEqual([
      'AAPL.US',
      'BRK.B.US',
      'X.DE',
    ]);
    expect(await source().search('nic')).toEqual([]);
  });
});

describe('the choice of a source', () => {
  it('stops the start over an unknown name or a missing key', () => {
    expect(chosenSource({})).toEqual({ source: undefined, key: '' });
    expect(chosenSource({ PRICE_SOURCE: ' yahoo ' }).source).toBe('yahoo');
    expect(chosenSource({ PRICE_SOURCE: 'eodhd', PRICE_API_KEY: ` ${KEY} ` })).toEqual({
      source: 'eodhd',
      key: KEY,
    });
    expect(() => chosenSource({ PRICE_SOURCE: 'stooq' })).toThrow(
      'PRICE_SOURCE is "stooq". Give one of: off, yahoo, eodhd',
    );
    expect(() => chosenSource({ PRICE_SOURCE: 'eodhd' })).toThrow('set PRICE_API_KEY');
    expect(() => chosenSource({ PRICE_API_KEY_FILE: '/nie/ma' })).toThrow('PRICE_API_KEY_FILE');
  });

  it('comes from the database when the setting says nothing', async () => {
    const q = (value?: string) => ({ query: async () => (value ? [{ value }] : []) as never });
    expect((await sourceInUse(q('yahoo'), {})).source).toBe('yahoo');
    expect((await sourceInUse(q(), {})).source).toBe('off');
    expect((await sourceInUse(q('yahoo'), { PRICE_SOURCE: 'off' })).source).toBe('off');
  });
});
