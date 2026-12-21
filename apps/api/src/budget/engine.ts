/** A month of the household budget in numbers. Pure: no database, no clock. */
import { addDays, daysBetween, monthRange, shiftMonth } from '../common/dates.js';
import { fromGrosze, grosze } from '../common/money.js';

export interface DaySum {
  date: string;
  expenses: number;
}

/** Spending so far on each day of `month`, up to `until`: the first value is the first day. */
export function running(days: DaySum[], month: string, until?: string): number[] {
  const { from, to } = monthRange(month);
  const end = until !== undefined && until < to ? until : to;
  const byDay = new Map<string, number>();
  for (const d of days) byDay.set(d.date, (byDay.get(d.date) ?? 0) + grosze(d.expenses));
  const out: number[] = [];
  let sum = 0;
  for (let i = 0; i <= daysBetween(from, end); i++) {
    sum += byDay.get(addDays(from, i)) ?? 0;
    out.push(fromGrosze(sum));
  }
  return out;
}

export interface MonthFlow {
  month: string;
  income: number;
  expenses: number;
}

/** `n` months ending with `last`; a month without any transaction is null, not zero. */
export function lastMonths(rows: MonthFlow[], last: string, n: number) {
  const known = new Map(rows.map((r) => [r.month, r]));
  return Array.from({ length: n }, (_, i) => {
    const month = shiftMonth(last, i - n + 1);
    const r = known.get(month);
    return {
      month,
      income: r?.income ?? null,
      expenses: r?.expenses ?? null,
      saved: r ? fromGrosze(grosze(r.income) - grosze(r.expenses)) : null,
    };
  });
}

/** Months the usual spending is taken from: up to 3 before `month` that have transactions. */
export const usualMonths = (rows: MonthFlow[], month: string): MonthFlow[] => {
  const from = shiftMonth(month, -3);
  return rows.filter((r) => r.month >= from && r.month < month);
};

export const average = (xs: number[]): number | null =>
  xs.length ? fromGrosze(Math.round(xs.reduce((s, x) => s + grosze(x), 0) / xs.length)) : null;

/** For how many months the money on the accounts would last at the usual spending; null when not known. */
export const cushion = (balance: number | null, usual: number | null): number | null =>
  balance === null || !usual ? null : Math.max(0, Math.round((balance / usual) * 10) / 10);

/** A place spending goes to: an envelope, regular payments, no envelope. */
export interface Group {
  id: string;
  envelopeId: number | null;
  name: string;
  /** Place on the list of envelope colours; null is grey. */
  color: number | null;
}
export interface GroupSum extends Payee {
  group: string;
  month: string;
}

/** Places of the month's spending in their own order, with the usual amount over `months` and the shops inside. */
export function compareGroups(rows: GroupSum[], order: Group[], month: string, months: string[]) {
  const total = rows.reduce((s, r) => s + (r.month === month ? grosze(r.amount) : 0), 0);
  return order.flatMap((g) => {
    const own = rows.filter((r) => r.group === g.id);
    const sum = (xs: GroupSum[]) => xs.reduce((s, r) => s + grosze(r.amount), 0);
    const now = own.filter((r) => r.month === month);
    const [amount, before] = [sum(now), sum(own.filter((r) => months.includes(r.month)))];
    if (amount === 0 && before === 0) return [];
    return [
      {
        ...g,
        amount: fromGrosze(amount),
        share: total > 0 ? amount / total : 0,
        usual: months.length ? fromGrosze(Math.round(before / months.length)) : null,
        // Of hidden purchases not even the names are known here.
        shops: g.id === 'personal' ? [] : byPayee(now),
      },
    ];
  });
}

export interface Payee {
  name: string;
  /** Same for one shop whatever its branch or number. */
  key: string;
  amount: number;
}

/** Sums by payee, the biggest first; the shortest of its names stands for all. */
export function byPayee(rows: Payee[]) {
  const out = new Map<string, { name: string; amount: number; count: number }>();
  for (const r of rows) {
    const p = out.get(r.key);
    if (!p) out.set(r.key, { name: r.name, amount: grosze(r.amount), count: 1 });
    else {
      p.amount += grosze(r.amount);
      p.count++;
      if (r.name.length < p.name.length) p.name = r.name;
    }
  }
  return [...out.values()]
    .map((p) => ({ ...p, amount: fromGrosze(p.amount) }))
    .sort((a, b) => b.amount - a.amount || a.name.localeCompare(b.name, 'pl'));
}
