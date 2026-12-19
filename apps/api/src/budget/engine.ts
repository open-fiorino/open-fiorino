/** A month of the household budget in numbers. Pure: no database, no clock. */
import { addDays, daysBetween } from '../common/dates.js';
import { fromGrosze, grosze } from '../common/money.js';
import { addMonths, monthRange } from '../envelopes/engine.js';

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
    const month = addMonths(last, i - n + 1);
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
  const from = addMonths(month, -3);
  return rows.filter((r) => r.month >= from && r.month < month);
};

export const average = (xs: number[]): number | null =>
  xs.length ? fromGrosze(Math.round(xs.reduce((s, x) => s + grosze(x), 0) / xs.length)) : null;

/** For how many months the money on the accounts would last at the usual spending; null when not known. */
export const cushion = (balance: number | null, usual: number | null): number | null =>
  balance === null || !usual ? null : Math.max(0, Math.round((balance / usual) * 10) / 10);

export interface CategorySum {
  id: number | null;
  name: string;
  month: string;
  amount: number;
}

/** Categories of `month` against their average over `months`, the biggest first. */
export function compareCategories(rows: CategorySum[], month: string, months: string[]) {
  const byId = new Map<number | null, { id: number | null; name: string; amount: number; before: number }>();
  for (const r of rows) {
    const c = byId.get(r.id) ?? { id: r.id, name: r.name, amount: 0, before: 0 };
    if (r.month === month) c.amount += grosze(r.amount);
    else if (months.includes(r.month)) c.before += grosze(r.amount);
    byId.set(r.id, c);
  }
  return [...byId.values()]
    .filter((c) => c.amount > 0 || c.before > 0)
    .map((c) => ({
      id: c.id,
      name: c.name,
      amount: fromGrosze(c.amount),
      usual: months.length ? fromGrosze(Math.round(c.before / months.length)) : null,
    }))
    .sort(
      (a, b) => b.amount - a.amount || (b.usual ?? 0) - (a.usual ?? 0) || a.name.localeCompare(b.name, 'pl'),
    );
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
