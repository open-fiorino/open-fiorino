import { daysBetween } from '../common/dates.js';
import { cashOf } from './mix.js';

/** Money put into the brokerage accounts and taken out of them, beside what they are worth. Pure. */

export interface MoneyOp {
  accountId: number;
  type: string;
  date: string;
  /** Account currency, signed. */
  amount: number;
  currency: string;
}

export interface Flow {
  date: string;
  /** Positive: paid in. */
  amount: number;
}

/** A transfer between own accounts takes at most this many days… */
const TRANSFER_DAYS = 3;
/** …and in another currency may differ from the NBP rate by this part. */
const RATE_SLACK = 0.03;

const isFlow = (o: MoneyOp) => o.type === 'deposit' || o.type === 'withdrawal';

/**
 * A withdrawal from one account and a deposit of the same money on another: moved, not paid in. Returned
 * as deposit -> withdrawal; each one is used once.
 */
export function ownTransfers<T extends MoneyOp>(
  ops: T[],
  rate: (currency: string, day: string) => number,
): Map<T, T> {
  const out = new Map<T, T>();
  const used = new Set<T>();
  const outgoing = ops.filter((o) => isFlow(o) && o.amount < 0);
  for (const into of ops.filter((o) => isFlow(o) && o.amount > 0)) {
    const fits = outgoing
      .filter((o) => {
        if (used.has(o) || o.accountId === into.accountId) return false;
        if (Math.abs(daysBetween(o.date, into.date)) > TRANSFER_DAYS) return false;
        if (o.currency === into.currency) return Math.abs(o.amount + into.amount) < 0.005;
        const a = -o.amount * rate(o.currency, o.date);
        const b = into.amount * rate(into.currency, into.date);
        return Math.abs(a - b) <= RATE_SLACK * Math.max(a, b);
      })
      .sort((a, b) => Math.abs(daysBetween(a.date, into.date)) - Math.abs(daysBetween(b.date, into.date)));
    if (!fits.length) continue;
    used.add(fits[0]);
    out.set(into, fits[0]);
  }
  return out;
}

export interface MoneyLines {
  /** Free cash on every day. */
  cash: number[];
  /** Own money put in so far, less what was taken out. */
  paid: number[];
  flows: Flow[];
}

/**
 * Cash and own money on each of `dates`. Accounts whose history does not say what was paid in are listed in
 * `missing` instead: without them the lines would lie. `rate`: the shown currency for one of the account's;
 * `level` moves paid money to the prices of each day. Accounts known by a stated value (`skip`) stay out.
 */
export function moneyLines(
  ops: MoneyOp[],
  dates: string[],
  rate: (currency: string, day: string) => number,
  oversold: ReadonlySet<number>,
  skip: ReadonlySet<number>,
  level: (day: string) => number = () => 1,
): { lines: MoneyLines | null; missing: number[] } {
  const counted = ops.filter((o) => o.type !== 'value' && !skip.has(o.accountId));
  const byAccount = new Map<number, MoneyOp[]>();
  for (const o of counted) byAccount.set(o.accountId, [...(byAccount.get(o.accountId) ?? []), o]);
  const missing = [...byAccount].flatMap(([id, list]) =>
    cashOf(list, oversold.has(id)) === null ? [id] : [],
  );
  if (missing.length || !byAccount.size) return { lines: null, missing };

  const moved = ownTransfers(counted, rate);
  const inside = new Set<MoneyOp>([...moved.keys(), ...moved.values()]);
  // Money on its way between two accounts is counted as if it came the day it left.
  const dayOf = (o: MoneyOp) => {
    const from = moved.get(o);
    return from && from.date < o.date ? from.date : o.date;
  };
  const byDay = <T>(list: T[], day: (x: T) => string) =>
    list.map((x) => ({ x, day: day(x) })).sort((a, b) => a.day.localeCompare(b.day));
  const all = byDay(counted, dayOf);
  const own = byDay(
    counted.filter((o) => isFlow(o) && !inside.has(o)),
    (o) => o.date,
  );
  const flows = own.map(({ x }) => ({ date: x.date, amount: x.amount * rate(x.currency, x.date) }));

  const balance = new Map<string, number>();
  let i = 0;
  let k = 0;
  let base = 0;
  const cash: number[] = [];
  const paid: number[] = [];
  for (const day of dates) {
    for (; i < all.length && all[i].day <= day; i++) {
      const { currency, amount } = all[i].x;
      balance.set(currency, (balance.get(currency) ?? 0) + amount);
    }
    for (; k < flows.length && flows[k].date <= day; k++) base += flows[k].amount / level(flows[k].date);
    cash.push([...balance].reduce((s, [currency, sum]) => s + sum * rate(currency, day), 0));
    paid.push(base * level(day));
  }
  return { lines: { cash, paid, flows }, missing: [] };
}
