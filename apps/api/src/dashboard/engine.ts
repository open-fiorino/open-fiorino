const cents = (x: number) => Math.round(x * 100);
const DAY_MS = 86_400_000;
const days = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / DAY_MS);

/** Spending faster than time by more than this share of the plan counts as too fast. */
export const FAST_MARGIN = 0.05;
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
  const length = days(from, to) + 1;
  const clamp = (n: number) => Math.min(Math.max(n, 0), length);
  const passed = clamp(days(from, day) + 1);
  const daysLeft = clamp(days(day, to) + 1);
  const left = (cents(plan) - cents(spent)) / 100;
  const spentShare = plan > 0 ? spent / plan : null;
  const timeShare = passed / length;
  const state =
    left < 0 ? 'over' : spentShare !== null && spentShare > timeShare + FAST_MARGIN ? 'fast' : 'ok';
  return {
    left,
    daysLeft,
    perDay: left > 0 && daysLeft > 0 ? Math.floor(cents(left) / daysLeft) / 100 : 0,
    spentShare,
    timeShare,
    state,
  };
}

/**
 * What is counted as savings: bank balances in zloty plus the investments. `rate` is today's PLN per unit of
 * the account currency; an account without a balance or a rate is skipped.
 */
export function savings(accounts: { balance: number | null; rate: number | null }[], investments: number) {
  const counted = accounts.filter((a) => a.balance !== null && a.rate !== null);
  const bank = counted.reduce((s, a) => s + cents(a.balance! * a.rate!), 0);
  return {
    total: (bank + cents(investments)) / 100,
    bank: bank / 100,
    investments,
    skipped: accounts.length - counted.length,
  };
}

/** Accounts whose newest statement row is older than `maxDays`. */
export function oldStatements<T extends { lastDate: string }>(
  accounts: T[],
  day: string,
  maxDays = OLD_STATEMENT_DAYS,
): (T & { days: number })[] {
  return accounts
    .map((a) => ({ ...a, days: days(a.lastDate, day) }))
    .filter((a) => a.days > maxDays)
    .sort((a, b) => b.days - a.days);
}

/** The last `n` days of a daily series, as dates and values. */
export function lastDays(dates: string[], values: number[], day: string, n = 365) {
  const start = new Date(Date.parse(day) - n * DAY_MS).toISOString().slice(0, 10);
  const i = dates.findIndex((d) => d >= start);
  const from = i < 0 ? dates.length : i;
  return { dates: dates.slice(from), values: values.slice(from) };
}
