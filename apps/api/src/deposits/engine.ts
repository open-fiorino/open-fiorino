/** Interest, tax and the value on a day of a term deposit: pure functions, money in the deposit's currency. */
import { addDays, addMonths, daysBetween } from '../common/dates.js';
import { fromGrosze, grosze } from '../common/money.js';
import { DEPOSIT_TAX } from './rules.js';

export const CAPITALIZATIONS = ['end', 'monthly', 'quarterly', 'yearly'] as const;
export type Capitalization = (typeof CAPITALIZATIONS)[number];
export const OUTCOMES = ['paid', 'renewed', 'broken'] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** Months between two capitalizations; null: only at the end. */
const STEP: Record<Capitalization, number | null> = { end: null, monthly: 1, quarterly: 3, yearly: 12 };
/** Banks in Poland count interest for the days the money is kept, of a year of 365 days, also in a leap year. */
export const YEAR_DAYS = 365;

export interface DepositTerms {
  amount: number;
  /** Percent a year before tax. */
  rate: number;
  startOn: string;
  /** The last day interest counts for. */
  endOn: string;
  capitalization: Capitalization;
  /** The day the money came back; the deposit counts up to the day before. Null while open. */
  closedOn: string | null;
}

/** One stretch between capitalizations, days counted both ends. */
export interface Period {
  from: string;
  to: string;
  /** What interest is counted on: the amount with the interest of the periods before, after tax. */
  base: number;
  interest: number;
  tax: number;
}

export interface Outlook {
  endOn: string;
  days: number;
  interest: number;
  tax: number;
  /** What the bank pays out after the last day. */
  atEnd: number;
}

/** The last day of a deposit of `months` months from `startOn`: the day before the same date that many months later. */
export const lastDay = (startOn: string, months: number) => addDays(addMonths(startOn, months), -1);

/** Up to the next full grosz; the float noise of a product that is already whole stays where it is. */
const up = (g: number) => Math.ceil(g - 1e-6);

/** Interest in grosze for `days` days on `base` grosze, and the tax on it, both rounded up to full grosze. */
function interestOf(base: number, rate: number, days: number): { interest: number; tax: number } {
  const interest = up((base * rate * days) / 100 / YEAR_DAYS);
  return { interest, tax: up(interest * DEPOSIT_TAX.rate) };
}

/** The stretches between capitalizations. */
function stretches(t: DepositTerms): { from: string; to: string }[] {
  const step = STEP[t.capitalization];
  if (step === null) return [{ from: t.startOn, to: t.endOn }];
  const out: { from: string; to: string }[] = [];
  for (let k = 0; ; k++) {
    const from = addMonths(t.startOn, k * step);
    if (from > t.endOn) break;
    const next = addDays(addMonths(t.startOn, (k + 1) * step), -1);
    out.push({ from, to: next < t.endOn ? next : t.endOn });
  }
  return out;
}

/** Every stretch with its interest and tax; the interest after tax of one is added to the base of the next. */
export function periods(t: DepositTerms): Period[] {
  let base = grosze(t.amount);
  return stretches(t).map(({ from, to }) => {
    const { interest, tax } = interestOf(base, t.rate, daysBetween(from, to) + 1);
    const p = { from, to, base: fromGrosze(base), interest: fromGrosze(interest), tax: fromGrosze(tax) };
    base += interest - tax;
    return p;
  });
}

/** What the deposit gives at its end: the interest and tax of all stretches, and the amount paid out. */
export function outlook(t: DepositTerms): Outlook {
  const ps = periods(t);
  const interest = ps.reduce((s, p) => s + grosze(p.interest), 0);
  const tax = ps.reduce((s, p) => s + grosze(p.tax), 0);
  return {
    endOn: t.endOn,
    days: daysBetween(t.startOn, t.endOn) + 1,
    interest: fromGrosze(interest),
    tax: fromGrosze(tax),
    atEnd: fromGrosze(grosze(t.amount) + interest - tax),
  };
}

/**
 * The value at the end of `day` with the interest after tax counted day by day, the way the stretch it is in would
 * pay it out if it ended that day; null before the first day and from the day the money came back. After the last
 * day it stays at the amount paid out until the person says what happened.
 */
export function valueOn(t: DepositTerms, day: string): number | null {
  if (day < t.startOn || (t.closedOn !== null && day >= t.closedOn)) return null;
  const until = day < t.endOn ? day : t.endOn;
  let value = grosze(t.amount);
  for (const p of periods(t)) {
    if (p.from > until) break;
    if (p.to <= until) {
      value += grosze(p.interest) - grosze(p.tax);
      continue;
    }
    const { interest, tax } = interestOf(grosze(p.base), t.rate, daysBetween(p.from, until) + 1);
    value += interest - tax;
  }
  return fromGrosze(value);
}

/**
 * What the bank usually gives back when the deposit is broken on `day`: the amount with the interest of the
 * stretches already paid out; the stretch going on loses its interest. The person types what really came.
 */
export function brokenOffer(t: DepositTerms, day: string): number {
  const done = periods(t).filter((p) => p.to < day);
  return fromGrosze(done.reduce((s, p) => s + grosze(p.interest) - grosze(p.tax), grosze(t.amount)));
}

/** Whether the deposit is past its last day and nobody said yet what happened. */
export const waiting = (t: DepositTerms, day: string) => t.closedOn === null && day > t.endOn;

/** Rates of a currency to zloty by day; a missing day has no rate. */
export type Rates = Record<string, number | null>;

/**
 * What deposits are worth in zloty at the end of `day`, each at the rate of its currency that day. One without a rate
 * that day is left out and named in `unrated`.
 */
export function worthIn(
  deposits: readonly (DepositTerms & { id: number; currency: string })[],
  rates: ReadonlyMap<string, Rates>,
  day: string,
): { value: number; unrated: number[] } {
  let sum = 0;
  const unrated: number[] = [];
  for (const d of deposits) {
    const value = valueOn(d, day);
    if (value === null) continue;
    const rate = d.currency === 'PLN' ? 1 : (rates.get(d.currency)?.[day] ?? null);
    if (rate === null) unrated.push(d.id);
    else sum += grosze(value * rate);
  }
  return { value: fromGrosze(sum), unrated };
}
