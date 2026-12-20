import { addMonths, daysBetween } from '../common/dates.js';

/** Whether an investment goal will be reached in time. Pure; described in `docs/calculations.md`. */

export interface Goal {
  amount: number;
  /** `YYYY-MM` */
  month: string;
  /** Typed; null: the pace of past deposits. */
  monthly: number | null;
  /** Expected return a year, in percent. */
  yearly: number;
}
export interface Outlook {
  /** `unknown`: nobody said how much goes in a month and the history does not tell. */
  status: 'reached' | 'onTime' | 'late' | 'passed' | 'unknown';
  /** The month the goal is reached at this pace; null: not within `MOST_YEARS`, or not known. */
  reached: string | null;
  /** What to put in every month to be on time; null when it is, or when there is no month left. */
  needed: number | null;
}

/** Further than this a forecast says nothing. */
const MOST_YEARS = 60;
/** A month as part of a year. */
const DAYS = 365.25 / 12;
const AVERAGE_OF = 12;

const index = (month: string) => Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1;
const monthAt = (i: number) => `${Math.floor(i / 12)}-${String((i % 12) + 1).padStart(2, '0')}`;
/** A yearly return as a monthly one: twelve of them in a row give the year. */
const perMonth = (yearly: number) => (1 + yearly / 100) ** (1 / 12) - 1;

/** `n` months from now, with `monthly` put in at the end of each, starting with the next one. */
export function worthAfter(value: number, monthly: number, yearly: number, n: number): number {
  const i = perMonth(yearly);
  const grown = (1 + i) ** n;
  return value * grown + monthly * (i ? (grown - 1) / i : n);
}

/** The lowest monthly payment, in whole grosze, that reaches `amount` in `n` months. */
export function neededMonthly(value: number, amount: number, yearly: number, n: number): number {
  const gap = amount - worthAfter(value, 0, yearly, n);
  if (gap <= 0) return 0;
  return Math.ceil(Math.round((gap / worthAfter(0, 1, yearly, n)) * 1e6) / 1e4) / 100;
}

export function outlook(value: number, pace: number | null, goal: Goal, today: string): Outlook {
  const now = index(today);
  const left = index(goal.month) - now;
  const done = (n: number, monthly: number) =>
    worthAfter(value, monthly, goal.yearly, n) >= goal.amount - 1e-6;
  if (done(0, 0)) return { status: 'reached', reached: null, needed: null };
  const monthly = goal.monthly ?? pace;
  let reached: string | null = null;
  if (monthly !== null)
    for (let n = 1; n <= MOST_YEARS * 12 && !reached; n++) if (done(n, monthly)) reached = monthAt(now + n);
  if (left < 0) return { status: 'passed', reached, needed: null };
  const needed = left ? neededMonthly(value, goal.amount, goal.yearly, left) : null;
  if (monthly === null) return { status: 'unknown', reached: null, needed };
  if (reached && reached <= goal.month) return { status: 'onTime', reached, needed: null };
  return { status: 'late', reached, needed };
}

/**
 * Average net payment a month over the last year, or since the history started when that is later (at least a month).
 * `flows` leave out moves between own accounts.
 */
export function paceOf(
  flows: { date: string; amount: number }[],
  since: string,
  today: string,
): { monthly: number; months: number } {
  const yearAgo = addMonths(today, -AVERAGE_OF);
  const from = since > yearAgo ? since : yearAgo;
  const months = from === yearAgo ? AVERAGE_OF : Math.max(1, daysBetween(from, today) / DAYS);
  const sum = flows
    .filter((f) => f.date <= today && (from === yearAgo ? f.date > from : f.date >= from))
    .reduce((s, f) => s + f.amount, 0);
  return { monthly: Math.round((sum / months) * 100) / 100, months: Math.round(months) };
}
