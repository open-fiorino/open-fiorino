import { describe, expect, it } from 'vitest';
import {
  cleanSales,
  priceHint,
  type RegisterSale,
  salesIn,
  salesQuery,
  salesSince,
  squareAround,
  toGrid,
} from './sales.js';
import { FakeSalesRegister, GeoportalSales } from './sales-register.js';

const TODAY = '2026-12-28';

const flat = (more: Partial<RegisterSale> = {}): RegisterSale => ({
  id: '1',
  deal: 'PL.REG|1',
  flat: 'B1_LOK1',
  kind: 'nieruchomoscLokalowa',
  use: 'mieszkalna',
  trade: 'wolnyRynek',
  market: 'rynekWtorny',
  share: '1/1',
  date: '2026-06-10',
  area: 50,
  price: 500_000,
  dealPrice: 500_000,
  ...more,
});

/** Rows a page of the register could hold, with every field the hint ignores filled with invented data. */
function row(n: number, more: Record<string, string> = {}): string {
  const f: Record<string, string> = {
    gid: String(n),
    TRAN_PRZESTRZEN_NAZW: 'PL.REG',
    TRAN_OZNACZENIE_TRANS: String(n),
    TRAN_RODZAJ_TRANS: 'wolnyRynek',
    TRAN_RODZAJ_RYNKU: 'rynekWtorny',
    TRAN_CENA_BRUTTO: '500000',
    DOK_TWORCA: 'Notariusz Przykładowy',
    NIER_RODZAJ: 'nieruchomoscLokalowa',
    NIER_UDZIAL: '1/1',
    LOK_ID_LOKALU: `B1_LOK${n}`,
    LOK_FUNKCJA: 'mieszkalna',
    LOK_POW_UZYT: '50',
    LOK_CENA_BRUTTO: '500000',
    LOK_ADRES: 'MSC:Przykładowo;UL:Zmyślona;NR_PORZ:1',
    ...more,
  };
  const fields = Object.entries(f).map(([k, v]) => `<ms:${k}>${v}</ms:${k}>`);
  const date = `<ms:DOK_DATA gml:id="lokale.${n}.DOK_DATA"><gml:timePosition>${more['DOK_DATA'] ?? '2026-06-10'}</gml:timePosition></ms:DOK_DATA>`;
  return `<wfs:member><ms:lokale gml:id="lokale.${n}">${fields.join('')}${date}</ms:lokale></wfs:member>`;
}
const page = (rows: string[]) =>
  `<?xml version='1.0' encoding="UTF-8" ?>\n<wfs:FeatureCollection numberReturned="${rows.length}">${rows.join('')}</wfs:FeatureCollection>\n`;

describe('the place', () => {
  it('turns degrees into metres of the grid of 1992', () => {
    const middle = toGrid({ lat: 52, lon: 19 });
    expect(middle.east).toBeCloseTo(500_000, 3);
    // A flat of the register at 519,862 north and 548,178 east, read back in degrees from the same service.
    const g = toGrid({ lat: 52.542435, lon: 19.710622 });
    expect(Math.abs(g.north - 519_862)).toBeLessThan(5);
    expect(Math.abs(g.east - 548_178)).toBeLessThan(5);
  });

  it('asks only with a square around the point rounded to a full kilometre', () => {
    const p = { lat: 52.231234, lon: 21.006789 };
    const g = toGrid(p);
    const s = squareAround(p, 1);
    expect(s.north % 1000).toBe(0);
    expect(s.east % 1000).toBe(0);
    expect(Math.abs(s.north - g.north)).toBeLessThanOrEqual(500);
    expect(Math.abs(s.east - g.east)).toBeLessThanOrEqual(500);
    expect(squareAround(p, 2)).toEqual({ ...s, half: 1000 });

    const url = new URL(salesQuery(s, '2024-12-28', 0));
    expect(`${url.origin}${url.pathname}`).toBe('https://mapy.geoportal.gov.pl/wss/service/rcn');
    const params = Object.fromEntries(url.searchParams);
    const filter = params['FILTER']!;
    expect({ ...params, FILTER: undefined }).toEqual({
      SERVICE: 'WFS',
      VERSION: '2.0.0',
      REQUEST: 'GetFeature',
      TYPENAMES: 'ms:lokale',
      COUNT: '1000',
      STARTINDEX: '0',
      FILTER: undefined,
    });
    const corners = [...filter.matchAll(/<gml:(?:lower|upper)Corner>([^<]*)</g)].map((m) => m[1]);
    expect(corners).toEqual([`${s.north - 500} ${s.east - 500}`, `${s.north + 500} ${s.east + 500}`]);
    const values = filter
      .replace(/<[^>]*>/g, ' ')
      .trim()
      .split(/\s+/);
    expect(values).toEqual(['GEOMETRIA', ...corners.join(' ').split(' '), 'DOK_DATA', '2024-12-28']);
    expect(url.href).not.toMatch(/52\.23|21\.00/);
  });
});

describe('a page of the register', () => {
  it('reads each flat without its address or notary', () => {
    const [sale] = salesIn(page([row(7, { TRAN_RODZAJ_RYNKU: 'rynekPierwotny', TRAN_CENA_BRUTTO: '' })]));
    expect(sale).toEqual({
      id: '7',
      deal: 'PL.REG|7',
      flat: 'B1_LOK7',
      kind: 'nieruchomoscLokalowa',
      use: 'mieszkalna',
      trade: 'wolnyRynek',
      market: 'rynekPierwotny',
      share: '1/1',
      date: '2026-06-10',
      area: 50,
      price: 500_000,
      dealPrice: null,
    });
    expect(JSON.stringify(sale)).not.toMatch(/Notariusz|Zmyślona/);
  });

  it('reads escaped text and a missing field as empty', () => {
    const [sale] = salesIn(page([row(1, { LOK_ID_LOKALU: 'A&amp;B', LOK_POW_UZYT: 'x' })]));
    expect(sale!.flat).toBe('A&B');
    expect(sale!.area).toBeNull();
    expect(salesIn(page([]))).toEqual([]);
    const bare = salesIn(page(['<ms:lokale gml:id="x"></ms:lokale>']));
    expect(bare[0]!.price).toBeNull();
  });

  it('refuses an error or a cut answer', () => {
    expect(() => salesIn('<ows:ExceptionReport>busy</ows:ExceptionReport>')).toThrow();
    expect(() => salesIn(page([row(1)]).slice(0, -30))).toThrow();
  });

  it('reads every page until one is not full', async () => {
    const asked: string[] = [];
    const full = Array.from({ length: 1000 }, (_, i) => row(i));
    const register = new GeoportalSales(async (url) => {
      asked.push(url);
      return page(asked.length === 1 ? full : [row(5000)]);
    });
    const rows = await register.sales({ north: 1000, east: 2000, half: 500 }, '2024-12-28');
    expect(rows).toHaveLength(1001);
    expect(asked.map((u) => new URL(u).searchParams.get('STARTINDEX'))).toEqual(['0', '1000']);
  });

  it('stops after ten full pages', async () => {
    const full = page(Array.from({ length: 1000 }, (_, i) => row(i)));
    let asked = 0;
    const register = new GeoportalSales(async () => (asked++, full));
    await register.sales({ north: 1000, east: 2000, half: 500 }, '2024-12-28');
    expect(asked).toBe(10);
  });
});

describe('cleaning', () => {
  const clean = (rows: RegisterSale[], area = 50) => cleanSales(rows, area, TODAY);

  it('keeps a flat sold whole on the free market, second hand', () => {
    expect(clean([flat()])).toEqual([{ date: '2026-06-10', area: 50, price: 500_000 }]);
    expect(clean([flat({ trade: 'sprzedazPrzetargowa', share: '' })])).toHaveLength(1);
  });

  it('leaves out shares, garages and other rooms, plots and first sales', () => {
    expect(clean([flat({ share: '1/289' })])).toEqual([]);
    expect(clean([flat({ use: 'garaz' })])).toEqual([]);
    expect(clean([flat({ use: 'inna' })])).toEqual([]);
    expect(clean([flat({ kind: 'nieruchomoscGruntowa' })])).toEqual([]);
    expect(clean([flat({ market: 'rynekPierwotny' })])).toEqual([]);
    expect(clean([flat({ trade: 'sprzedazBezprzetargowa' })])).toEqual([]);
  });

  it('leaves out a flat without its own area or price', () => {
    expect(clean([flat({ area: null })])).toEqual([]);
    expect(clean([flat({ area: 0 })])).toEqual([]);
    expect(clean([flat({ price: null })])).toEqual([]);
    expect(clean([flat({ price: 0 })])).toEqual([]);
  });

  it('leaves out joint deeds: several flats in one deal, or a flat priced above its deal', () => {
    const two = [flat({ id: '1', flat: 'L1' }), flat({ id: '2', flat: 'L2' })];
    expect(clean(two)).toEqual([]);
    // A garage in the same deal does not make it joint: the flat has its own price.
    expect(clean([flat({ dealPrice: 560_000 }), flat({ id: '2', flat: 'G1', use: 'garaz' })])).toHaveLength(
      1,
    );
    expect(clean([flat({ price: 600_000, dealPrice: 500_000 })])).toEqual([]);
    expect(clean([flat({ dealPrice: null })])).toHaveLength(1);
  });

  it('keeps flats 25% smaller to 25% larger', () => {
    const sizes = [37, 37.5, 50, 62.5, 63].map((area, i) => flat({ id: String(i), deal: `d|${i}`, area }));
    expect(clean(sizes).map((s) => s.area)).toEqual([37.5, 50, 62.5]);
  });

  it('keeps deeds of the last two years, and refuses wrong days', () => {
    expect(salesSince(TODAY)).toBe('2024-12-28');
    const days = ['2024-12-27', '2024-12-28', '2026-12-28', '2026-12-29', '2026-02-30', 'wczoraj', ''];
    const rows = days.map((date, i) => flat({ id: String(i), deal: `d|${i}`, date }));
    expect(clean(rows).map((s) => s.date)).toEqual(['2024-12-28', '2026-12-28']);
    expect(clean([flat({ date: '2026-06-10T00:00:00Z' })])[0]!.date).toBe('2026-06-10');
  });

  it('refuses prices per m² no flat could have', () => {
    expect(clean([flat({ price: 40_000 })])).toEqual([]);
    expect(clean([flat({ price: 5_100_000, dealPrice: null })])).toEqual([]);
    expect(clean([flat({ price: 50_000 })])).toHaveLength(1);
    expect(clean([flat({ price: 5_000_000, dealPrice: null })])).toHaveLength(1);
  });

  it('counts a row given twice once', () => {
    expect(clean([flat(), flat()])).toHaveLength(1);
    // The same flat of the same deal under another row of the register.
    expect(clean([flat(), flat({ id: '2' })])).toHaveLength(1);
  });
});

describe('the hint', () => {
  const sales = (perM2: number[], date = '2026-06-10') =>
    perM2.map((p) => ({ date, area: 50, price: p * 50 }));

  it('gives nothing below ten sales', () => {
    expect(priceHint(sales([1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => n * 1000)), [], TODAY)).toBeNull();
  });

  it('shows the middle and the middle half of the prices per m²', () => {
    const hint = priceHint(sales([10, 11, 12, 13, 14, 15, 16, 17, 18, 19].map((n) => n * 1000)), [], TODAY);
    expect(hint).toEqual({
      count: 10,
      median: 14_500,
      low: 12_250,
      high: 16_750,
      newest: '2026-06-10',
      indexQuarter: null,
    });
  });

  it('moves older sales to today by the index and names the newest day', () => {
    const index = [
      { quarter: '2025-Q1', value: 100 },
      { quarter: '2026-Q3', value: 110 },
    ];
    const old = sales(Array(10).fill(10_000), '2025-02-01');
    const hint = priceHint([...old, { date: '2026-09-01', area: 50, price: 550_000 }], index, TODAY)!;
    expect(hint.median).toBe(11_000);
    expect(hint.newest).toBe('2026-09-01');
    expect(hint.indexQuarter).toBe('2026-Q3');
  });
});

describe('the invented register', () => {
  const fake = new FakeSalesRegister();
  it('fails in the west, has three flats in the east and plenty elsewhere', async () => {
    await expect(fake.sales({ north: 0, east: 200_000, half: 500 }, '2000-01-01')).rejects.toThrow();
    expect(await fake.sales({ north: 0, east: 800_000, half: 500 }, '2000-01-01')).toHaveLength(3);
    expect((await fake.sales({ north: 0, east: 600_000, half: 1000 }, '2000-01-01')).length).toBe(100);
  });
});
