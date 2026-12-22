import { addDays, addMonths } from '../common/dates.js';
import type { AssetClass } from '../investments/mix.js';
import { LIMITS } from './catalogue.js';
import { type Earned, levels, once } from './engine.js';
import { lastDay, monthOf } from './months.js';

/** Investing of one person, only on accounts they own. Pure: no database, no clock. */

export interface Asset {
  assetClass: Exclude<AssetClass, 'cash'>;
  metal: boolean;
  /** Value and cost at the end of each month it was held, oldest first. */
  months: { month: string; value: number; cost: number }[];
  /** Purchases still held. */
  lots: { date: string }[];
}
export interface InvestingFacts {
  today: string;
  accounts: { wrapper: string }[];
  /** Whether everything sold had been bought: otherwise results are not known. */
  whole: boolean;
  /** Prices are still on their way. */
  waiting: boolean;
  /** Something was sold that the data never bought, or held before the data starts: older purchases are not known. */
  gaps: boolean;
  /** Each day from the first purchase: value, result so far, value known only as stated. */
  days: { date: string; value: number; pnl: number; stated: number }[];
  trades: {
    date: string;
    type: 'buy' | 'sell';
    assetClass: AssetClass;
    redemption: boolean;
  }[];
  assets: Asset[];
  dividend: string | null;
  /** Own money paid in, in zloty. */
  deposits: { date: string; amount: number; wrapper: string }[];
  /** What was paid to IKE and IKZE in each year with known limits. */
  limits: { year: number; kind: 'ike' | 'ikze'; paid: number; limit: number }[];
  /** Price level at the end of years; missing: not known. */
  prices: Record<number, number>;
}

const firstOf = (days: (string | null | undefined)[]) =>
  days.filter((d): d is string => !!d).sort()[0] ?? null;

/**
 * Growth of money in the portfolio without what was paid in or taken out: 1 on the first day. Days without any
 * value to grow from keep it still.
 */
export function growth(days: InvestingFacts['days']): { date: string; index: number }[] {
  let index = 1;
  return days.map((d, i) => {
    const before = days[i - 1];
    if (before) {
      const result = d.pnl - before.pnl;
      const flow = d.value - before.value - result;
      const base = before.value - before.stated + Math.max(0, flow - (d.stated - before.stated));
      if (base > 0.005) index *= Math.max(0, 1 + result / base);
    }
    return { date: d.date, index };
  });
}

/** Falls of at least `LIMITS.drop` from the highest point: the day each was reached and the day it was made up for. */
export function drops(line: { date: string; index: number }[]) {
  const out: { from: string; back: string | null }[] = [];
  let peak = 0;
  let low: { from: string; back: string | null } | null = null;
  for (const p of line) {
    // The same price again is the same height, though a long product of daily changes may miss it by a hair.
    if (p.index >= peak * (1 - 1e-9)) {
      if (low) low.back = p.date;
      low = null;
      peak = Math.max(peak, p.index);
    } else if (!low && p.index <= peak * (1 - LIMITS.drop)) {
      low = { from: p.date, back: null };
      out.push(low);
    }
  }
  return out;
}

export function investingMoments(f: InvestingFacts): Earned[] {
  const { today, trades } = f;
  const buys = trades.filter((t) => t.type === 'buy');
  const sells = trades.filter((t) => t.type === 'sell' && !t.redemption);
  const first = buys[0]?.date ?? null;

  return [
    ...levels(
      'investingYears',
      LIMITS.yearsInvesting.map((n) =>
        first && addMonths(first, 12 * n) <= today ? addMonths(first, 12 * n) : null,
      ),
    ),
    ...once('firstPurchase', first),
    ...once('firstDividend', f.dividend),
    ...once('firstBond', buys.find((b) => b.assetClass === 'bond')?.date),
    ...once('firstEtf', buys.find((b) => b.assetClass === 'fund')?.date),
    ...once('fullIke', fullYear(f, 'ike')),
    ...once('fullIkze', fullYear(f, 'ikze')),
    ...(f.whole ? results(f, sells) : []),
  ].filter((e) => e.on <= today);
}

/** The first day payments to one IKE or IKZE in a year reached its limit. */
function fullYear(f: InvestingFacts, kind: 'ike' | 'ikze'): string | null {
  const own = f.deposits.filter((d) => d.wrapper === kind);
  return firstOf(
    f.limits
      .filter((l) => l.kind === kind && l.paid >= l.limit - 0.005)
      .map((l) => {
        let sum = 0;
        const year = own.filter((d) => d.date.startsWith(`${l.year}-`));
        const day = year.find((d) => (sum += d.amount) >= l.limit - 0.005)?.date;
        // Paid more than the file shows, as stated by the person: the last payment known, or the end of the year.
        return day ?? year.at(-1)?.date ?? `${l.year}-12-31`;
      }),
  );
}

/** Moments that need the result of the portfolio. */
function results(f: InvestingFacts, sells: { date: string }[]): Earned[] {
  const { days, today, assets, prices } = f;
  if (!days.length) return [];
  const line = growth(days);
  const at = (day: string) => line.findLast((p) => p.date <= day)?.index ?? null;
  const months = [...new Set(days.map((d) => monthOf(d.date)))].filter((m) => lastDay(m) < today);
  /** Growth in a year held from its first day to the last. */
  const over = (from: string, to: string) => {
    const [a, b] = [at(from), at(to)];
    const start = days.findLast((d) => d.date <= from);
    return a && b !== null && start && start.value - start.stated > 0.005 ? b / a - 1 : null;
  };
  const years = [...new Set(months.map((m) => Number(m.slice(0, 4))))]
    .filter((y) => `${y}-12-31` < today)
    .map((y) => ({ y, gain: over(`${y - 1}-12-31`, `${y}-12-31`) }));
  const falls = drops(line);
  const times = (n: number) =>
    firstOf(assets.map((a) => endOf(a.months.find((m) => m.cost > 0 && m.value >= n * m.cost)?.month)));

  return [
    ...once('greenYear', endOfYear(years.find((y) => (y.gain ?? 0) > 0)?.y)),
    ...once('doubled', times(2)),
    ...once('tenTimes', times(10)),
    ...once('backFromBottom', firstOf(falls.map((d) => d.back))),
    ...once(
      'beatInflation',
      endOfYear(
        years.find(({ y, gain }) => {
          const [now, before] = [prices[y], prices[y - 1]];
          return gain !== null && !!now && !!before && gain > now / before - 1;
        })?.y,
      ),
    ),
    ...once(
      'steelNerves',
      firstOf(
        falls.map(({ from }) => {
          const calm = addDays(from, LIMITS.calmDays);
          return calm <= today && !sells.some((s) => s.date >= from && s.date <= calm) ? calm : null;
        }),
      ),
    ),
  ];
}
const endOf = (month: string | null | undefined) => (month ? lastDay(month) : null);
const endOfYear = (year: number | undefined) => (year ? `${year}-12-31` : null);
