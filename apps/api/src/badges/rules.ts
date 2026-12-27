import { addMonths } from '../common/dates.js';
import { LIMITS, type RuleId } from './catalogue.js';
import type { InvestingFacts } from './moments-investing.js';
import { lastDay } from './months.js';

/**
 * The five rules of a good investor. Each says the first day it was met and how things stand now. Pure: no database,
 * no clock. What is not known is not guessed: such a rule is not met, and says so.
 */

export interface MonthMoney {
  month: string;
  income: number;
  expenses: number;
}

/** How a rule stands now. `share`: how far it is on its way, 0 to 1, to find the one closest to being met. */
export type RuleNow =
  | { known: false }
  | {
      known: true;
      met: boolean;
      share: number;
      /** Safety cushion: months of usual spending in the bank, and what is missing to the threshold, in zloty. */
      months?: number;
      missing?: number;
      /** Regularity: quarters in a row with a purchase, up to now. */
      quarters?: number;
      /** Account for the future: the last payment. */
      last?: string | null;
      /** Spread risk: kinds of assets and the share of the largest company. */
      kinds?: number;
      biggest?: number;
      /** Patience (also `months`, missing without a purchase held): how long the oldest one still held is held. */
    };
export interface RuleResult {
  /** The first day it was met; null: never, as far as the data tells. */
  first: string | null;
  now: RuleNow;
}

const UNKNOWN: RuleNow = { known: false };
const firstOf = (days: (string | null | undefined)[]) =>
  days.filter((d): d is string => !!d).sort()[0] ?? null;
const round = (n: number, places = 2) => Math.round(n * 10 ** places) / 10 ** places;

/** Usual spending of a month out of the full ones up to `month`, at most twelve; null when too few are known. */
export function usualSpending(months: MonthMoney[], month: string): number | null {
  const known = months.filter((m) => m.month <= month && m.expenses > 0).slice(-12);
  if (known.length < LIMITS.monthsToKnowSpending) return null;
  return known.reduce((s, m) => s + m.expenses, 0) / known.length;
}

/** Money of the home in bank accounts at the end of each month, the present one up to today. */
export interface CushionFacts {
  months: MonthMoney[];
  wealth: { month: string; day: string; bank: number | null }[];
}

/** Money in bank accounts for at least three usual months of spending. */
export function safetyCushion({ months, wealth }: CushionFacts): RuleResult {
  const need = (month: string) => {
    const usual = usualSpending(months, month);
    return usual === null ? null : LIMITS.cushionMonths * usual;
  };
  const first =
    wealth.find((w) => {
      const n = need(w.month);
      return n !== null && w.bank !== null && w.bank >= n;
    })?.day ?? null;
  const last = wealth.at(-1);
  const usual = last && usualSpending(months, last.month);
  if (!last || last.bank === null || !usual) return { first, now: UNKNOWN };
  const n = LIMITS.cushionMonths * usual;
  return {
    first,
    now: {
      known: true,
      met: last.bank >= n,
      share: Math.max(0, Math.min(1, last.bank / n)),
      months: round(Math.max(0, last.bank) / usual, 1),
      missing: round(Math.max(0, n - last.bank)),
    },
  };
}

/** Quarters counted from the year 0, so that following ones differ by one. */
const quarterOf = (day: string) =>
  Number(day.slice(0, 4)) * 4 + Math.floor((Number(day.slice(5, 7)) - 1) / 3);

/** A purchase in each of four quarters in a row. */
export function regularity(f: InvestingFacts): RuleResult {
  const buys = f.trades.filter((t) => t.type === 'buy').map((t) => t.date);
  const has = new Set(buys.map(quarterOf));
  const row = (q: number) =>
    Array.from({ length: LIMITS.quarters }, (_, i) => q - i).every((x) => has.has(x));
  const first = buys.toSorted().find((d) => row(quarterOf(d))) ?? null;
  const present = quarterOf(f.today);
  // The present quarter is never a gap: it may still have its purchase.
  let q = has.has(present) ? present : present - 1;
  let quarters = 0;
  while (has.has(q--)) quarters++;
  const met = quarters >= LIMITS.quarters;
  if (!met && f.gaps) return { first, now: UNKNOWN };
  return {
    first,
    now: { known: true, met, share: Math.min(quarters, LIMITS.quarters) / LIMITS.quarters, quarters },
  };
}

/** A payment to an IKE or an IKZE; it counts as made now within a year of the last one. */
export function futureAccount(f: InvestingFacts): RuleResult {
  const paid = f.deposits
    .filter((d) => d.wrapper === 'ike' || d.wrapper === 'ikze')
    .map((d) => d.date)
    .toSorted();
  const first = paid[0] ?? null;
  const last = paid.at(-1) ?? null;
  // An account whose payments are not in the data may have had them before the file.
  if (!last && f.accounts.some((a) => a.wrapper === 'ike' || a.wrapper === 'ikze'))
    return { first, now: UNKNOWN };
  const met = !!last && addMonths(last, LIMITS.paidWithinMonths) > f.today;
  return { first, now: { known: true, met, share: 0, last } };
}

/** At the end of a month at least two kinds of assets, and no company above a tenth of the portfolio. */
export function spreadRisk(f: InvestingFacts): RuleResult {
  const months = [...new Set(f.assets.flatMap((a) => a.months.map((m) => m.month)))].sort();
  const at = (month: string) => {
    const held = f.assets.flatMap((a) => {
      const value = a.months.find((m) => m.month === month)?.value ?? 0;
      return value > 0 ? [{ ...a, value }] : [];
    });
    const whole = held.reduce((s, a) => s + a.value, 0);
    const kinds = new Set(held.map((a) => (a.metal ? 'metal' : a.assetClass))).size;
    const largest = Math.max(0, ...held.filter((a) => a.assetClass === 'stock').map((a) => a.value));
    return { kinds, biggest: whole > 0 ? largest / whole : 0, whole };
  };
  const ok = (s: ReturnType<typeof at>) =>
    s.whole > 0 && s.kinds >= LIMITS.kinds && s.biggest <= LIMITS.oneCompany + 1e-9;
  const month = months.find((m) => lastDay(m) <= f.today && ok(at(m)));
  const first = month ? lastDay(month) : null;
  const latest = months.at(-1);
  if (f.waiting) return { first, now: UNKNOWN };
  if (!latest) return { first, now: { known: true, met: false, share: 0, kinds: 0, biggest: 0 } };
  const now = at(latest);
  if (now.whole <= 0) return { first, now: UNKNOWN };
  const spread = Math.min(now.kinds, LIMITS.kinds) / LIMITS.kinds;
  const small = now.biggest > LIMITS.oneCompany ? LIMITS.oneCompany / now.biggest : 1;
  return {
    first,
    now: {
      known: true,
      met: ok(now),
      share: (spread + small) / 2,
      kinds: now.kinds,
      biggest: round(now.biggest, 4),
    },
  };
}

/** Whole months from `from` to `to`. */
export function monthsFrom(from: string, to: string): number {
  const n =
    (Number(to.slice(0, 4)) - Number(from.slice(0, 4))) * 12 +
    Number(to.slice(5, 7)) -
    Number(from.slice(5, 7));
  return Math.max(0, to.slice(8) < from.slice(8) ? n - 1 : n);
}

/** A purchase still held after three years. */
export function patience(f: InvestingFacts): RuleResult {
  const oldest = firstOf(f.assets.flatMap((a) => a.lots.map((l) => l.date)));
  const reached = oldest && addMonths(oldest, 12 * LIMITS.yearsHeld);
  const first = reached && reached <= f.today ? reached : null;
  const months = oldest ? monthsFrom(oldest, f.today) : 0;
  const met = months >= 12 * LIMITS.yearsHeld;
  // Sold more than bought, or held before the file: older purchases are not known.
  if (!met && f.gaps) return { first, now: UNKNOWN };
  const share = Math.min(1, months / (12 * LIMITS.yearsHeld));
  return { first, now: { known: true, met, share, ...(oldest && { months }) } };
}

export const investingRules = (f: InvestingFacts) => ({
  regularity: regularity(f),
  futureAccount: futureAccount(f),
  spreadRisk: spreadRisk(f),
  patience: patience(f),
});

/**
 * Of the rules never met, the one closest to being met, by what is known now; null when none is known or none is
 * on its way yet.
 */
export function closest(rules: { id: RuleId; met: string | null; now: RuleNow }[]): RuleId | null {
  let best: { id: RuleId; share: number } | null = null;
  for (const r of rules)
    if (!r.met && r.now.known && !r.now.met && r.now.share > 0 && (!best || r.now.share > best.share))
      best = { id: r.id, share: r.now.share };
  return best?.id ?? null;
}
