/** Prices of flats sold nearby, from the public register of prices: pure functions, money in zloty. */
import { addMonths } from '../common/dates.js';
import { type IndexQuarter, indexOn } from './engine.js';

/** A point in degrees (WGS 84), as a person marks it. */
export interface Point {
  lat: number;
  lon: number;
}

/** A square in metres of the Polish grid (EPSG:2180): north and east of its middle, half of its side. */
export interface Square {
  north: number;
  east: number;
  half: number;
}

/** One row of the register, only the fields the hint needs: no address, no notary, no parties. */
export interface RegisterSale {
  /** The row of the register. */
  id: string;
  /** The deal: its register and its mark there. */
  deal: string;
  /** The flat: its id in the register of buildings. */
  flat: string;
  /** `nieruchomoscLokalowa` for a flat. */
  kind: string;
  /** `mieszkalna` for a dwelling, `garaz`, `inna`… */
  use: string;
  /** `wolnyRynek`, `sprzedazPrzetargowa`… */
  trade: string;
  /** `rynekWtorny` or `rynekPierwotny`. */
  market: string;
  /** `1/1` when sold whole. */
  share: string;
  /** The day of the deed, as written in the register. */
  date: string;
  area: number | null;
  /** The price of the flat itself. */
  price: number | null;
  /** The price of the whole deal. */
  dealPrice: number | null;
}

/** A sale left after cleaning. */
export interface Sale {
  date: string;
  area: number;
  price: number;
}

export interface PriceHint {
  count: number;
  /** Per m², moved to today by the index. */
  median: number;
  low: number;
  high: number;
  newest: string;
  /** The quarter of the index prices were moved to; null without an index. */
  indexQuarter: string | null;
}

/** Sales from this far back count. */
export const MONTHS_BACK = 24;
/** Fewer sales give no hint. */
export const MIN_SALES = 10;
/** A flat 25% smaller to 25% larger is similar. */
const AREA_SPAN = 0.25;
/** A price per m² outside this range is a mistake of the register. */
const PER_M2 = { min: 1_000, max: 100_000 };
const TRADES = new Set(['wolnyRynek', 'sprzedazPrzetargowa']);

const a = 6_378_137;
const f = 1 / 298.257222101;
const e2 = 2 * f - f * f;
const ep2 = e2 / (1 - e2);
const rad = (deg: number) => (deg * Math.PI) / 180;

/** Degrees to metres of the grid of 1992 (EPSG:2180): Transverse Mercator on GRS 80, meridian 19°, scale 0.9993. */
export function toGrid(p: Point): { north: number; east: number } {
  const phi = rad(p.lat);
  const sin = Math.sin(phi);
  const cos = Math.cos(phi);
  const n = a / Math.sqrt(1 - e2 * sin * sin);
  const t = Math.tan(phi) ** 2;
  const c = ep2 * cos * cos;
  const A = rad(p.lon - 19) * cos;
  const e4 = e2 * e2;
  const e6 = e4 * e2;
  const m =
    a *
    ((1 - e2 / 4 - (3 * e4) / 64 - (5 * e6) / 256) * phi -
      ((3 * e2) / 8 + (3 * e4) / 32 + (45 * e6) / 1024) * Math.sin(2 * phi) +
      ((15 * e4) / 256 + (45 * e6) / 1024) * Math.sin(4 * phi) -
      ((35 * e6) / 3072) * Math.sin(6 * phi));
  const k = 0.9993;
  const x =
    k * n * (A + ((1 - t + c) * A ** 3) / 6 + ((5 - 18 * t + t * t + 72 * c - 58 * ep2) * A ** 5) / 120);
  const y =
    k *
    (m +
      n *
        Math.tan(phi) *
        ((A * A) / 2 +
          ((5 - t + 9 * c + 4 * c * c) * A ** 4) / 24 +
          ((61 - 58 * t + t * t + 600 * c - 330 * ep2) * A ** 6) / 720));
  return { north: y - 5_300_000, east: x + 500_000 };
}

/** A square of `km` around the point rounded to the nearest full kilometre of the grid: the point itself never leaves. */
export function squareAround(p: Point, km: number): Square {
  const g = toGrid(p);
  return { north: Math.round(g.north / 1000) * 1000, east: Math.round(g.east / 1000) * 1000, half: km * 500 };
}

export const REGISTER_URL = 'https://mapy.geoportal.gov.pl/wss/service/rcn';
/** Rows of one page of the register. */
export const PAGE = 1000;

/** The question for one page: flats in the square with a deed from `since` on. */
export function salesQuery(s: Square, since: string, start: number): string {
  const lower = `${s.north - s.half} ${s.east - s.half}`;
  const upper = `${s.north + s.half} ${s.east + s.half}`;
  const filter =
    '<fes:Filter xmlns:fes="http://www.opengis.net/fes/2.0" xmlns:gml="http://www.opengis.net/gml/3.2"><fes:And>' +
    '<fes:BBOX><fes:ValueReference>GEOMETRIA</fes:ValueReference>' +
    `<gml:Envelope srsName="urn:ogc:def:crs:EPSG::2180"><gml:lowerCorner>${lower}</gml:lowerCorner>` +
    `<gml:upperCorner>${upper}</gml:upperCorner></gml:Envelope></fes:BBOX>` +
    '<fes:PropertyIsGreaterThanOrEqualTo><fes:ValueReference>DOK_DATA</fes:ValueReference>' +
    `<fes:Literal>${since}</fes:Literal></fes:PropertyIsGreaterThanOrEqualTo></fes:And></fes:Filter>`;
  const query = new URLSearchParams({
    SERVICE: 'WFS',
    VERSION: '2.0.0',
    REQUEST: 'GetFeature',
    TYPENAMES: 'ms:lokale',
    COUNT: String(PAGE),
    STARTINDEX: String(start),
    FILTER: filter,
  });
  return `${REGISTER_URL}?${query}`;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const text = (s: string) => s.replace(/&(amp|lt|gt|quot|apos);/g, (_, e: string) => ENTITIES[e]!).trim();

function field(row: string, name: string): string {
  const found = new RegExp(`<ms:${name}(?:\\s[^>]*)?>([\\s\\S]*?)</ms:${name}>`).exec(row);
  return text((found?.[1] ?? '').replace(/<[^>]*>/g, ''));
}

function amount(s: string): number | null {
  const n = s === '' ? NaN : Number(s);
  return Number.isFinite(n) ? n : null;
}

/** The rows of one page of the register; an answer that is not a list of flats is refused. */
export function salesIn(xml: string): RegisterSale[] {
  if (!/<wfs:FeatureCollection[\s>]/.test(xml) || !/<\/wfs:FeatureCollection>\s*$/.test(xml))
    throw new Error('register: no list of sales');
  return [...xml.matchAll(/<ms:lokale[\s>][\s\S]*?<\/ms:lokale>/g)].map(([row]) => ({
    id: field(row, 'gid'),
    deal: `${field(row, 'TRAN_PRZESTRZEN_NAZW')}|${field(row, 'TRAN_OZNACZENIE_TRANS')}`,
    flat: field(row, 'LOK_ID_LOKALU'),
    kind: field(row, 'NIER_RODZAJ'),
    use: field(row, 'LOK_FUNKCJA'),
    trade: field(row, 'TRAN_RODZAJ_TRANS'),
    market: field(row, 'TRAN_RODZAJ_RYNKU'),
    share: field(row, 'NIER_UDZIAL'),
    date: field(row, 'DOK_DATA'),
    area: amount(field(row, 'LOK_POW_UZYT')),
    price: amount(field(row, 'LOK_CENA_BRUTTO')),
    dealPrice: amount(field(row, 'TRAN_CENA_BRUTTO')),
  }));
}

/** The first day sales count from. */
export const salesSince = (today: string) => addMonths(today, -MONTHS_BACK);

const realDay = (d: string) => /^\d{4}-\d{2}-\d{2}$/.test(d) && new Date(d).toISOString().startsWith(d);

/**
 * Flats like the person's: dwellings sold whole on the free market, second hand, each with its own price and area,
 * 25% smaller to 25% larger, from the last two years. A row given twice counts once; a deal of several flats
 * is left out, as its price is not of one flat.
 */
export function cleanSales(rows: readonly RegisterSale[], area: number, today: string): Sale[] {
  const seen = new Set<string>();
  const once = rows.filter((r) => {
    const keys = [`row ${r.id}`, `flat ${r.deal} ${r.flat}`];
    if (keys.some((k) => seen.has(k))) return false;
    keys.forEach((k) => seen.add(k));
    return true;
  });
  const dwellings = once.filter((r) => r.kind === 'nieruchomoscLokalowa' && r.use === 'mieszkalna');
  const flatsInDeal = new Map<string, number>();
  for (const r of dwellings) flatsInDeal.set(r.deal, (flatsInDeal.get(r.deal) ?? 0) + 1);
  const since = salesSince(today);
  const out: Sale[] = [];
  for (const r of dwellings) {
    const date = r.date.slice(0, 10);
    if (flatsInDeal.get(r.deal)! > 1) continue;
    if (!TRADES.has(r.trade) || r.market !== 'rynekWtorny' || !['', '1/1'].includes(r.share)) continue;
    if (!realDay(date) || date < since || date > today) continue;
    if (r.area === null || r.price === null || r.area <= 0 || r.price <= 0) continue;
    if (r.dealPrice !== null && r.price > r.dealPrice) continue;
    if (Math.abs(r.area - area) > area * AREA_SPAN) continue;
    const perM2 = r.price / r.area;
    if (perM2 < PER_M2.min || perM2 > PER_M2.max) continue;
    out.push({ date, area: r.area, price: r.price });
  }
  return out;
}

/** The value at a share of the sorted list, between neighbours. */
function quantile(sorted: readonly number[], q: number): number {
  const at = (sorted.length - 1) * q;
  const lo = Math.floor(at);
  const hi = Math.min(lo + 1, sorted.length - 1);
  return sorted[lo]! + (sorted[hi]! - sorted[lo]!) * (at - lo);
}

/**
 * The middle price per m² and the range of the middle half, older sales moved to today by the index of dwelling
 * prices; null with fewer than `MIN_SALES`.
 */
export function priceHint(
  sales: readonly Sale[],
  index: readonly IndexQuarter[],
  today: string,
): PriceHint | null {
  if (sales.length < MIN_SALES) return null;
  const now = indexOn(index, today);
  const perM2 = sales
    .map((s) => {
      const then = indexOn(index, s.date);
      const moved = now && then ? now.value / then.value : 1;
      return (s.price / s.area) * moved;
    })
    .toSorted((x, y) => x - y);
  return {
    count: sales.length,
    median: Math.round(quantile(perM2, 0.5)),
    low: Math.round(quantile(perM2, 0.25)),
    high: Math.round(quantile(perM2, 0.75)),
    newest: sales.reduce((n, s) => (s.date > n ? s.date : n), sales[0]!.date),
    indexQuarter: now?.quarter ?? null,
  };
}
