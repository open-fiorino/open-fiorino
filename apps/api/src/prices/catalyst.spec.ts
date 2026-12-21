import { afterEach, describe, expect, it, vi } from 'vitest';
import { catalystName, nominalOf } from './catalyst.js';
import { CatalystPrices, MarketPrices, YahooPrices } from './sources.js';

afterEach(() => vi.unstubAllGlobals());

/** 2 and 3 March 2026 at midnight in Warsaw. */
const DAYS = [1772406000, 1772492400];
const ISIN = 'PLPKN0000018';

const net = (page = '') => {
  const asked: string[] = [];
  vi.stubGlobal('fetch', (url: string) => {
    asked.push(url);
    if (url.includes('chart-json')) {
      const data = [
        { t: DAYS[0], c: 100.5 },
        { t: DAYS[1], c: 0 },
      ];
      return Promise.resolve(new Response(`\n\n${JSON.stringify([{ data }])}`));
    }
    return Promise.resolve(new Response(page));
  });
  return asked;
};

describe('catalystName', () => {
  it('knows listed bonds by their name', () => {
    expect(catalystName('ABC0628.PL')).toBe('ABC0628');
    expect(catalystName('ds1030.wa')).toBe('DS1030');
    for (const s of ['ABC1328.PL', 'CDR.PL', 'EDO0534@2024-05-10', 'ABC0628.US', 'ABC0628']) {
      expect(catalystName(s)).toBeNull();
    }
  });
});

describe('nominalOf', () => {
  it('is the power of ten closest to the price of one bond', () => {
    expect([101.8, 60, 5, 1012, 9890, null, 0].map(nominalOf)).toEqual([
      100, 100, 100, 1000, 10000, 100, 100,
    ]);
  });
});

describe('CatalystPrices', () => {
  it('asks by the known ISIN and reads days in Warsaw time', async () => {
    const asked = net();
    const h = await new CatalystPrices().history('ABC0628.WA', '2026-03-02', ISIN);
    expect(h).toMatchObject({ currency: 'PLN', kind: 'bond', percent: true });
    expect(h!.prices).toEqual([{ date: '2026-03-02', close: 100.5 }]);
    expect(asked).toHaveLength(1);
    expect(decodeURIComponent(asked[0])).toContain(`"isin":"${ISIN}"`);
    expect(decodeURIComponent(asked[0])).toContain('"from":"2026-03-02"');
  });
  it('finds the ISIN on the page of the bond once', async () => {
    const asked = net(`<td>PLPKN0000019</td><td>${ISIN}</td>`);
    const source = new CatalystPrices();
    expect(await source.search('ABC0628')).toEqual([
      { symbol: 'ABC0628.PL', name: 'ABC0628', exchange: 'Catalyst' },
    ]);
    expect(await source.history('ABC0628.WA', '2026-03-02')).not.toBeNull();
    expect(asked.filter((u) => u.includes('nazwa=ABC0628'))).toHaveLength(1);
  });
  it('does not know a bond without a page', async () => {
    net('nothing here');
    expect(await new CatalystPrices().history('ABC0628.WA', '2026-03-02')).toBeNull();
    expect(await new CatalystPrices().search('ABC')).toEqual([]);
  });
  it('is asked only about listed bonds', async () => {
    const asked = net(ISIN);
    await new MarketPrices(new YahooPrices()).search('ABC0628');
    await new MarketPrices(new YahooPrices()).history('CDR.WA', '2026-03-02').catch(() => null);
    expect(asked[0]).toContain('gpwcatalyst.pl');
    expect(asked[1]).toContain('finance.yahoo.com');
  });
});
