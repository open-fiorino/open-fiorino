import { daysBetween, monthRange, shiftMonth } from '../common/dates.js';
import { fromGrosze, grosze } from '../common/money.js';
import type { Budget } from '../savings/engine.js';

/** Spending faster than time by more than this share of the plan counts as too fast. */
const FAST_MARGIN = 0.05;
/** A statement older than this many days is worth replacing with a fresh one. */
export const OLD_STATEMENT_DAYS = 30;

export interface Pace {
  left: number;
  /** Days of the month still ahead, today included. */
  daysLeft: number;
  /** What can still be spent each day so the plan holds; 0 once nothing is left. */
  perDay: number;
  /** Share of the plan already spent; null without a plan. */
  spentShare: number | null;
  /** Share of the month gone, today included. */
  timeShare: number;
  state: 'ok' | 'fast' | 'over';
}

/** How the month's spending keeps up with the month itself. */
export function pace(plan: number, spent: number, day: string, from: string, to: string): Pace {
  const length = daysBetween(from, to) + 1;
  const clamp = (n: number) => Math.min(Math.max(n, 0), length);
  const passed = clamp(daysBetween(from, day) + 1);
  const daysLeft = clamp(daysBetween(day, to) + 1);
  const left = (grosze(plan) - grosze(spent)) / 100;
  const spentShare = plan > 0 ? spent / plan : null;
  const timeShare = passed / length;
  const state =
    left < 0 ? 'over' : spentShare !== null && spentShare > timeShare + FAST_MARGIN ? 'fast' : 'ok';
  return {
    left,
    daysLeft,
    perDay: left > 0 && daysLeft > 0 ? Math.floor(grosze(left) / daysLeft) / 100 : 0,
    spentShare,
    timeShare,
    state,
  };
}

/**
 * Balances of accounts together. `rate` is today's PLN per unit of the account currency; an account without a balance
 * or a rate is skipped.
 */
export function onAccounts(accounts: { balance: number | null; rate: number | null }[]) {
  const counted = accounts.filter((a) => a.balance !== null && a.rate !== null);
  return {
    balance: fromGrosze(counted.reduce((s, a) => s + grosze(a.balance! * a.rate!), 0)),
    skipped: accounts.length - counted.length,
  };
}

/** Months a line of the dashboard goes back, with the present one. */
export const LINE_MONTHS = 12;

/** Spending of a month added up day by day, to `day`; what is dated later counts on the last one. */
export function addedUp(rows: { date: string; spent: number }[], month: string, day: string): number[] {
  const { from, to } = monthRange(month);
  const days = Array.from({ length: daysBetween(from, day < to ? day : to) + 1 }, () => 0);
  for (const r of rows)
    if (r.date >= from && r.date <= to)
      days[Math.min(daysBetween(from, r.date), days.length - 1)]! += grosze(r.spent);
  let sum = 0;
  return days.map((x) => fromGrosze((sum += x)));
}

/** The ends of the last months, and `day` as the end of the present one. */
export const monthEnds = (day: string, n = LINE_MONTHS): string[] =>
  Array.from({ length: n }, (_, i) =>
    i === n - 1 ? day : monthRange(shiftMonth(day.slice(0, 7), i - n + 1)).to,
  );

export interface Trend {
  /** What this month changed; null when that is not known. */
  change: number | null;
  /** Amounts at the ends of the last months, the last one now. */
  line: number[];
}

/**
 * Accounts with a balance and transactions, back from the balance of today. The line begins where the statements of
 * all of them do; one that began at zero does not hold the others back.
 */
export function accountsTrend(
  accounts: { id: number; balance: number; rate: number }[],
  sums: { accountId: number; month: string; amount: number }[],
  day: string,
): Trend {
  const now = day.slice(0, 7);
  const known = accounts.flatMap((a) => {
    const own = sums.filter((s) => s.accountId === a.id);
    if (!own.length) return [];
    const opening = own.reduce((s, x) => s - grosze(x.amount), grosze(a.balance));
    const first = own.reduce((m, x) => (x.month < m ? x.month : m), now);
    return [{ ...a, own, first, limits: opening !== 0 }];
  });
  if (!known.length) return { change: null, line: [] };
  const all = known.map((a) => a.first).sort();
  const start = known.filter((a) => a.limits).reduce((m, a) => (a.first > m ? a.first : m), all[0]!);
  const inPln = (of: (s: { month: string }) => boolean, base: 0 | 1) =>
    fromGrosze(
      known.reduce((s, a) => {
        const moved = a.own.filter(of).reduce((x, y) => x + grosze(y.amount), 0);
        return s + Math.round((base ? grosze(a.balance) - moved : moved) * a.rate);
      }, 0),
    );
  return {
    change: known.some((a) => a.own.some((s) => s.month === now)) ? inPln((s) => s.month === now, 0) : null,
    line: monthEnds(day)
      .map((d) => d.slice(0, 7))
      .filter((m) => m >= start)
      .map((m) => inPln((s) => s.month > m, 1)),
  };
}

/** Term deposits at the ends of months from the first with any, and what this month changed. */
export function depositsTrend(values: number[]): Trend {
  const first = values.findIndex((v) => v !== 0);
  if (first < 0) return { change: null, line: [] };
  const [before, now] = [values.at(-2), values.at(-1)!];
  return {
    change: before === undefined ? null : fromGrosze(grosze(now) - grosze(before)),
    line: values.slice(first),
  };
}

/** The value at the ends of months, and the result of this one: a deposit or a withdrawal is none. */
export function investmentsTrend(dates: string[], value: number[], result: number[], day: string): Trend {
  const at = (d: string) => dates.findLastIndex((x) => x <= d);
  const ends = monthEnds(day);
  const [before, last] = [at(ends.at(-2)!), at(day)];
  return {
    change: last < 0 ? null : fromGrosze(grosze(result[last]!) - (before < 0 ? 0 : grosze(result[before]!))),
    line: ends.map(at).flatMap((i) => (i < 0 ? [] : [value[i]!])),
  };
}

/** What is owed at the ends of months, and the principal repaid this month with overpayments. */
export function loansTrend(
  loans: {
    rows: { date: string; principal: number }[];
    overpaid: { date: string; amount: number }[];
    owed: (at: string) => number;
  }[],
  day: string,
): Trend {
  if (!loans.length) return { change: null, line: [] };
  const from = `${day.slice(0, 7)}-01`;
  const during = (x: { date: string }) => x.date >= from && x.date <= day;
  const repaid = loans.reduce(
    (s, l) =>
      s +
      l.rows.filter(during).reduce((x, r) => x + grosze(r.principal), 0) +
      l.overpaid.filter(during).reduce((x, o) => x + grosze(o.amount), 0),
    0,
  );
  const line = monthEnds(day).map((d) => fromGrosze(loans.reduce((s, l) => s + grosze(l.owed(d)), 0)));
  const first = line.findIndex((x) => x > 0);
  return { change: repaid ? -fromGrosze(repaid) : 0, line: first < 0 ? [] : line.slice(first) };
}

/** Payments ahead: the next ones, and their sum before the next income, or to the end of the month without one. */
export function ahead<T extends { date: string; kind: string; amount: number }>(
  events: T[],
  day: string,
  count = 3,
) {
  const payments = events.filter((e) => e.kind !== 'income');
  const income = events.find((e) => e.kind === 'income')?.date ?? null;
  const end = monthRange(day.slice(0, 7)).to;
  const before = payments.filter((e) => (income === null ? e.date <= end : e.date < income));
  return {
    next: payments.slice(0, count),
    income,
    amount: fromGrosze(before.reduce((s, e) => s + grosze(e.amount), 0)),
  };
}

/** Events of the calendar the dashboard counts: while payments are off, only loan installments. */
export const withPayments = <T extends { loanId: number | null }>(events: T[], bills: boolean): T[] =>
  bills ? events : events.filter((e) => e.loanId !== null);

/** Expenses to sort, for things to do: without a budget nothing asks for a category or an envelope. */
export const toSort = (budget: Budget, counts: { uncategorized: number; noEnvelope: number }) =>
  budget === 'none' ? { uncategorized: 0, noEnvelope: 0 } : counts;

/** Less spending is good news only when it is at least this share and this amount below the month before. */
export const LESS_SHARE = 0.05;
export const LESS_AMOUNT = 50;

export interface LowerSpending {
  /** The last whole month, and the one before it. */
  month: string;
  before: string;
  spent: number;
  previous: number;
  less: number;
}

/**
 * The last whole month against the one before, when it was clearly lower. Silent when an account seen in full has
 * no transaction in either month or a statement older than `OLD_STATEMENT_DAYS`, or a purchase has no rate in PLN.
 * `spent`: everyday spending by month in PLN; `accounts`: the months each account has transactions in and the last
 * day of its statements.
 */
export function lowerSpending(
  day: string,
  spent: { month: string; spent: number; noRate: number }[],
  accounts: { months: string[]; lastFile: string | null }[],
): LowerSpending | null {
  const month = shiftMonth(day.slice(0, 7), -1);
  const before = shiftMonth(month, -1);
  if (!accounts.length) return null;
  const whole = accounts.every(
    (a) =>
      a.months.includes(month) &&
      a.months.includes(before) &&
      (a.lastFile === null || daysBetween(a.lastFile, day) <= OLD_STATEMENT_DAYS),
  );
  const of = (m: string) => spent.filter((s) => s.month === m);
  if (!whole || [...of(month), ...of(before)].some((s) => s.noRate > 0)) return null;
  const sum = (m: string) => of(m).reduce((s, x) => s + grosze(x.spent), 0);
  const [now, then] = [sum(month), sum(before)];
  const less = then - now;
  if (then <= 0 || less < grosze(LESS_AMOUNT) || less < then * LESS_SHARE) return null;
  return { month, before, spent: fromGrosze(now), previous: fromGrosze(then), less: fromGrosze(less) };
}
