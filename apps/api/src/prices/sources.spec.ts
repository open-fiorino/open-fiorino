import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NbpRates, YahooPrices } from './sources.js';

afterEach(() => vi.unstubAllGlobals());

const answer = (body: unknown) =>
  vi.fn(async (_url: string, _init?: RequestInit) => new Response(JSON.stringify(body), { status: 200 }));

describe('price and rate sources', () => {
  it('ask NBP only for a plain currency code', async () => {
    const fetch = answer({ rates: [{ effectiveDate: '2024-01-02', mid: 4 }] });
    vi.stubGlobal('fetch', fetch);
    expect(await new NbpRates().rates('X/../../a?b', '2024-01-01', '2024-01-05')).toEqual([]);
    expect(fetch).not.toHaveBeenCalled();
    expect(await new NbpRates().rates('usd', '2024-01-01', '2024-01-05')).toEqual([
      { date: '2024-01-02', rate: 4 },
    ]);
    expect(String(fetch.mock.calls[0][0])).toContain('/rates/a/usd/2024-01-01/2024-01-05/');
  });

  it('do not follow a redirect to another address', async () => {
    const fetch = answer({ quotes: [] });
    vi.stubGlobal('fetch', fetch);
    await new YahooPrices().search('CD Projekt');
    const [, init] = fetch.mock.calls[0];
    expect(init?.redirect).toBe('error');
  });

  describe('dividends that come with the prices', () => {
    const noon = (date: string) => Date.parse(`${date}T12:00:00Z`) / 1000;
    const chart = (currency: string, events?: object) => ({
      chart: {
        result: [
          {
            meta: { gmtoffset: 3600, currency, instrumentType: 'EQUITY' },
            timestamp: [noon('2026-06-10')],
            indicators: { quote: [{ close: [100] }] },
            ...(events && { events }),
          },
        ],
      },
    });
    const history = async (body: object) => {
      const fetch = answer(body);
      vi.stubGlobal('fetch', fetch);
      const h = await new YahooPrices().history('ABC.L', '2026-01-02');
      expect(String(fetch.mock.calls[0]![0])).toContain('events=div,split');
      return h!;
    };

    it('keep their days, amounts and currency, beside the splits', async () => {
      const h = await history(
        chart('GBp', {
          dividends: {
            b: { date: noon('2026-06-10'), amount: 12.5 },
            a: { date: noon('2026-03-10'), amount: 3 },
            c: { date: noon('2026-06-10') + 60, amount: 2.5 },
            zero: { date: noon('2026-01-10'), amount: 0 },
          },
          splits: { s: { date: noon('2026-04-01'), numerator: 10, denominator: 1 } },
        }),
      );
      expect(h.currency).toBe('GBp');
      expect(h.dividends).toEqual([
        { date: '2026-03-10', amount: 3 },
        { date: '2026-06-10', amount: 15 },
      ]);
      expect(h.splits).toEqual([{ date: '2026-04-01', ratio: 10 }]);
    });

    it('may be none, and the prices come as before', async () => {
      const h = await history(chart('PLN'));
      expect(h.dividends).toEqual([]);
      expect(h.prices).toHaveLength(1);
    });
  });

  describe('a trading day listed without a close', () => {
    const at = (date: string, hour: number) => Date.parse(`${date}T00:00:00Z`) / 1000 + hour * 3600;
    const chart = (rows: [number, number | null][]) => ({
      chart: {
        result: [
          {
            meta: { gmtoffset: 3600, currency: 'EUR', instrumentType: 'ETF' },
            timestamp: rows.map((r) => r[0]),
            indicators: { quote: [{ close: rows.map((r) => r[1]) }] },
          },
        ],
      },
    });
    const daily = chart([
      [at('2026-12-17', 8), 100],
      [at('2026-12-18', 8), null],
      [at('2026-12-21', 8), null],
      [at('2026-12-22', 8), 104],
    ]);
    const serve = (hourly: () => Response) =>
      vi.fn(async (url: string) =>
        url.includes('interval=1h') ? hourly() : new Response(JSON.stringify(daily)),
      );

    beforeEach(() => void vi.useFakeTimers({ now: Date.parse('2026-12-22T20:00:00Z'), toFake: ['Date'] }));
    afterEach(() => void vi.useRealTimers());

    it('takes the last hourly quote and keeps the daily closes', async () => {
      const hourly = chart([
        [at('2026-12-17', 16), 99],
        [at('2026-12-18', 9), 101],
        [at('2026-12-18', 16), 102],
        [at('2026-12-22', 16), 90],
      ]);
      vi.stubGlobal(
        'fetch',
        serve(() => new Response(JSON.stringify(hourly))),
      );
      const h = await new YahooPrices().history('VWCE.DE', '2026-12-17');
      expect(h?.prices).toEqual([
        { date: '2026-12-17', close: 100 },
        { date: '2026-12-18', close: 102 },
        { date: '2026-12-22', close: 104 },
      ]);
    });

    it('asks from the day it is told, so the days before a trade are in it', async () => {
      const get = serve(() => new Response(JSON.stringify(daily)));
      vi.stubGlobal('fetch', get);
      await new YahooPrices().history('VWCE.DE', '2026-11-02');
      const asked = Number(new URL(get.mock.calls[0]![0]).searchParams.get('period1'));
      expect(asked).toBeLessThanOrEqual(Date.parse('2026-11-02') / 1000);
    });

    it('stays empty when hourly quotes are refused', async () => {
      vi.stubGlobal(
        'fetch',
        serve(() => new Response('{"chart":{"result":null}}', { status: 422 })),
      );
      const h = await new YahooPrices().history('VWCE.DE', '2026-12-17');
      expect(h?.prices.map((p) => p.date)).toEqual(['2026-12-17', '2026-12-22']);
    });
  });
});
