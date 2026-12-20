import { addDays, addMonths } from '../common/dates.js';
import { round } from '../common/money.js';
import type { EngineInstrument, EngineOp } from './engine.js';
import { splitFactor } from './engine.js';

/** Dividends of shares: which are missing from the history and what the next year may bring. Pure. */

export interface Dividend {
  /** The first day without the right to it: whoever held the share the evening before gets it. */
  date: string;
  /** For one of today's shares, in the major unit of the currency of the quotes. */
  amount: number;
}
interface Split {
  date: string;
  ratio: number;
}

/** A payout may come this long after the day without the right; most come sooner. */
export const PAYOUT_DAYS = 60;

/** How many of today's shares one share of that day became. */
const sharesSince = (day: string, splits: Split[]) =>
  splits.filter((s) => s.date > day).reduce((f, s) => f * s.ratio, 1);

/** What was paid for one share as it was then: ten times today's amount before a split of 1 into 10. */
export const perShareThen = (d: Dividend, splits: Split[]) =>
  round(d.amount * sharesSince(d.date, splits), 6);

/**
 * Yahoo turns a dividend declared in another currency into zloty at a rate of its own. That happens to companies from
 * abroad listed in Warsaw, which only the ISIN tells; not knowing it, the amount may be wrong as well.
 */
export const isApproximate = (listing: string, isin: string | null) =>
  /\.(PL|WA)$/.test(listing) && !isin?.startsWith('PL');

export interface Missing {
  accountId: number;
  date: string;
  /** Held the evening before, as shares were then. */
  quantity: number;
  perShare: number;
  /** Before tax. */
  total: number;
}

/**
 * Dividends of one share with no payout on the account from the day without the right until `PAYOUT_DAYS` later, once
 * those days have passed. The amount of a payout does not matter: a broker may have taken the tax already.
 */
export function missing(
  ops: EngineOp[],
  share: EngineInstrument,
  dividends: Dividend[],
  today: string,
): Missing[] {
  const out: Missing[] = [];
  for (const accountId of new Set(ops.map((o) => o.accountId))) {
    const own = ops.filter((o) => o.accountId === accountId && o.instrumentId === share.id);
    const trades = own.filter((o) => (o.type === 'buy' || o.type === 'sell') && o.quantity);
    for (const d of dividends) {
      const last = addDays(d.date, PAYOUT_DAYS);
      if (last > today) continue;
      const held = trades
        .filter((o) => o.date < d.date)
        .reduce((s, o) => s + (o.type === 'buy' ? 1 : -1) * o.quantity! * splitFactor(o, share), 0);
      if (held < 1e-6) continue;
      if (own.some((o) => o.type === 'dividend' && o.amount > 0 && o.date >= d.date && o.date <= last))
        continue;
      out.push({
        accountId,
        date: d.date,
        quantity: round(held / sharesSince(d.date, share.splits), 6),
        perShare: perShareThen(d, share.splits),
        total: round(held * d.amount),
      });
    }
  }
  return out;
}

/** What one of today's shares paid in the 12 months up to `today`. */
export const lastYear = (dividends: Dividend[], today: string) =>
  dividends
    .filter((d) => d.date > addMonths(today, -12) && d.date <= today)
    .reduce((s, d) => s + d.amount, 0);
