import { cleanSymbol } from '../prices/symbols.js';
import { catalystName } from '../prices/catalyst.js';
import { parseBondSymbol } from './bonds.js';

/** What the portfolio is made of, its plan, its dividends and the market. Pure: no database, no clock. */
export const ASSET_CLASSES = ['stock', 'fund', 'bond', 'cash'] as const;
export type AssetClass = (typeof ASSET_CLASSES)[number];
export const REGIONS = ['pl', 'us', 'eu', 'em', 'world', 'other'] as const;
export type Region = (typeof REGIONS)[number];

/**
 * Shares of the whole, rounded to tenths of a percent so that they add up to exactly 100%: the rest
 * goes to the largest remainders. Nothing to share gives zeros.
 */
export function shares(values: number[]): number[] {
  const units = 1000;
  const total = values.reduce((s, v) => s + Math.max(0, v), 0);
  if (total <= 0) return values.map(() => 0);
  const exact = values.map((v) => (Math.max(0, v) / total) * units);
  const out = exact.map(Math.floor);
  const order = exact.map((x, i) => ({ i, rest: x - Math.floor(x) })).sort((a, b) => b.rest - a.rest);
  let left = units - out.reduce((s, v) => s + v, 0);
  for (const { i } of order) {
    if (left <= 0) break;
    out[i]++;
    left--;
  }
  return out.map((u) => u / units);
}

/** Groups amounts by key, largest first, each with its share of the whole. */
export function breakdown<K extends string>(items: { key: K; value: number }[]) {
  const sums = new Map<K, number>();
  for (const it of items) sums.set(it.key, (sums.get(it.key) ?? 0) + it.value);
  const rows = [...sums].map(([key, value]) => ({ key, value })).sort((a, b) => b.value - a.value);
  const s = shares(rows.map((r) => r.value));
  return rows.map((r, i) => ({ ...r, share: s[i] }));
}

/** Typed-in class first, then what the source says, then a guess from the name. */
export function classOf(
  kind: 'stock' | 'fund' | 'bond' | null,
  note: AssetClass | null,
  name: string,
): Exclude<AssetClass, 'cash'> {
  if (note && note !== 'cash') return note;
  if (kind) return kind;
  return /\b(ETF|UCITS|fund|fundusz)\b/i.test(name) ? 'fund' : 'stock';
}

const EMERGING = new Set(['CZ']);
const DEVELOPED_EUROPE = new Set([
  'DE',
  'UK',
  'FR',
  'NL',
  'ES',
  'IT',
  'PT',
  'BE',
  'AT',
  'FI',
  'IE',
  'CH',
  'DK',
  'SE',
  'NO',
]);

/**
 * Typed-in region first. A share belongs to the region of its market; a fund or a bond has no region
 * of its own, so without a note it is unknown (null).
 */
export function regionOf(symbol: string, assetClass: AssetClass, note: Region | null): Region | null {
  if (note) return note;
  if (assetClass === 'bond' && (parseBondSymbol(symbol) || catalystName(symbol))) return 'pl';
  if (assetClass !== 'stock') return null;
  const market = /\.([A-Z]{2})$/.exec(cleanSymbol(symbol))?.[1] ?? '';
  if (market === 'PL') return 'pl';
  if (market === 'US') return 'us';
  if (EMERGING.has(market)) return 'em';
  if (DEVELOPED_EUROPE.has(market)) return 'eu';
  return null;
}

/**
 * Free cash of one account in its currency: the sum of every operation. Known only when the history
 * is complete: there is a deposit, nothing was sold beyond what was bought, and the sum is not below zero.
 */
export function cashOf(ops: { type: string; amount: number }[], oversold: boolean): number | null {
  if (oversold || !ops.some((o) => o.type === 'deposit')) return null;
  const sum = ops.reduce((s, o) => s + (o.type === 'value' ? 0 : o.amount), 0);
  return sum < -0.005 ? null : Math.max(0, sum);
}

/** Free cash of each account, in its currency and at the rate of the day; null when the history does not say it. */
export function freeCash<A extends { id: number; currency: string }>(
  accounts: A[],
  ops: { accountId: number; instrumentId: number | null; type: string; amount: number }[],
  oversold: ReadonlySet<number>,
  rate: (currency: string) => number,
) {
  return accounts.flatMap((account) => {
    const own = ops.filter((o) => o.accountId === account.id);
    if (!own.length) return [];
    const amount = cashOf(
      own,
      own.some((o) => o.instrumentId !== null && oversold.has(o.instrumentId)),
    );
    return [{ account, amount, value: amount === null ? null : amount * rate(account.currency) }];
  });
}

/** Share minus plan in percentage points; null without a plan. */
export const deviation = (share: number, target: number | null) =>
  target === null ? null : Math.round((share * 100 - target) * 10) / 10;

/** Price of the fund in PLN on every day: the last close so far; null before the first one. */
export function indexOn(
  prices: { date: string; close: number }[],
  rate: (date: string) => number,
  dates: string[],
): (number | null)[] {
  let p = -1;
  return dates.map((day) => {
    while (p + 1 < prices.length && prices[p + 1].date <= day) p++;
    return p < 0 ? null : prices[p].close * rate(day);
  });
}

export interface MarketTrade {
  date: string;
  type: 'buy' | 'sell';
  /** In PLN, positive. */
  amount: number;
}

/**
 * The same purchases on the same days put into one market fund: each buy buys the fund for the same
 * money, each sale sells the fund for the same money while there is any left. Result on every day,
 * counted like the portfolio's: value + money from sales − money spent. Null when the fund has no
 * price on the day of the first purchase.
 */
export function market(
  trades: MarketTrade[],
  prices: { date: string; close: number }[],
  rate: (date: string) => number,
  dates: string[],
): number[] | null {
  const sorted = [...trades].sort((a, b) => a.date.localeCompare(b.date));
  if (!sorted.length || !prices.length || prices[0].date > sorted[0].date) return null;
  let p = -1;
  const priceOn = (day: string) => {
    while (p + 1 < prices.length && prices[p + 1].date <= day) p++;
    return prices[p].close * rate(day);
  };
  let units = 0;
  let spent = 0;
  let received = 0;
  let t = 0;
  return dates.map((day) => {
    while (t < sorted.length && sorted[t].date <= day) {
      const trade = sorted[t++];
      const price = priceOn(trade.date);
      if (trade.type === 'buy') {
        units += trade.amount / price;
        spent += trade.amount;
      } else {
        const sold = Math.min(units, trade.amount / price);
        units -= sold;
        received += sold * price;
      }
    }
    return units * priceOn(day) + received - spent;
  });
}
