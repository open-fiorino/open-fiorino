import { majorOf, unitOf } from './currency.js';

export interface Close {
  date: string;
  close: number;
}
export interface Split {
  date: string;
  ratio: number;
}
export interface Dividend {
  date: string;
  amount: number;
}
export interface Stored {
  currency: string | null;
  prices: Close[];
  splits: Split[];
  dividends: Dividend[];
}
export interface Answer {
  currency: string;
  prices: Close[];
  /** Missing: not asked for this time. */
  splits?: Split[];
  dividends?: Dividend[];
}

const DAY = 86_400_000;
const near = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) <= 5 * DAY;
const same = (a: Split, b: Split) => near(a.date, b.date) && Math.abs(a.ratio / b.ratio - 1) < 0.01;

/** How many of today's shares one share of that day became. */
export const sharesSince = (splits: Split[], date: string) =>
  splits.reduce((n, s) => (s.date > date ? n * s.ratio : n), 1);

/** `now` over `before`: days of `now` win, the others stay. */
function over<T extends { date: string }>(before: T[], now: T[]): T[] {
  const byDay = new Map(before.map((x) => [x.date, x]));
  for (const x of now) byDay.set(x.date, x);
  return [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * Stored quotes with the ones just fetched. A day never goes away: a source that answers with less, or with nothing,
 * leaves the rest as it was. Stored closes and dividends are for shares after every split known then, so a split that
 * is new converts them. Quotes in another currency cannot stand on one line, so then only the new ones stay.
 */
export function merge(stored: Stored, answer: Answer): Omit<Stored, 'currency'> {
  if (stored.currency && majorOf(stored.currency) !== majorOf(answer.currency))
    return { prices: answer.prices, splits: answer.splits ?? [], dividends: answer.dividends ?? [] };
  const fresh = (answer.splits ?? []).filter((s) => !stored.splits.some((old) => same(old, s)));
  const scale = stored.currency ? unitOf(stored.currency) / unitOf(answer.currency) : 1;
  const today = (date: string, x: number) => (x * scale) / sharesSince(fresh, date);
  const untouched = scale === 1 && !fresh.length;
  return {
    prices: over(
      untouched ? stored.prices : stored.prices.map((p) => ({ date: p.date, close: today(p.date, p.close) })),
      answer.prices,
    ),
    // The same split may be a day apart in two sources; the one known first keeps its day.
    splits: over(stored.splits, fresh),
    dividends: over(
      untouched
        ? stored.dividends
        : stored.dividends.map((d) => ({ date: d.date, amount: today(d.date, d.amount) })),
      answer.dividends ?? [],
    ),
  };
}
