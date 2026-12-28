/** Yearly reports: pure functions, money in zloty outside and whole grosze inside. */
import { addDays, monthEnd } from '../common/dates.js';
import { fromGrosze, grosze } from '../common/money.js';
import type { Installment } from '../loans/engine.js';
import { tr } from '../i18n/texts.js';

const ratio = (a: number, b: number) => (b === 0 ? null : Math.round((a / b) * 10_000) / 10_000);

const pad = (n: number) => String(n).padStart(2, '0');
const monthStart = (key: string) => `${key}-01`;

/** The end of the year before, then the end of every month of `year` up to `end`, which closes the list. */
export function checkpoints(year: number, end: string): string[] {
  const out = [`${year - 1}-12-31`];
  for (let m = 1; m <= 12; m++) {
    const e = monthEnd(year, m);
    if (e >= end) {
      out.push(end);
      break;
    }
    out.push(e);
  }
  return out;
}

/** Months of `year` up to the one holding `end`, as `RRRR-MM`. */
function monthsOf(year: number, end: string): string[] {
  const last = end.startsWith(`${year}-`) ? Number(end.slice(5, 7)) : 12;
  return Array.from({ length: last }, (_, i) => `${year}-${pad(i + 1)}`);
}

// ---------------------------------------------------------------- savings and investments

export interface BankHistory {
  id: number;
  name: string;
  balance: number;
  balanceDate: string;
  /** Sum of the account's transactions per day, oldest first. */
  days: { date: string; amount: number }[];
  /** For an account in another currency: PLN per unit on each checkpoint, null where NBP gave none yet. */
  rates?: Record<string, number | null>;
}

/** Value in PLN at the end of `date`; null when the rate of a foreign account is not known on it. */
function plnAt(a: BankHistory, date: string): number | null {
  if (!a.rates) return grosze(balanceAt(a, date));
  const rate = a.rates[date];
  return rate == null ? null : Math.round(grosze(balanceAt(a, date)) * rate);
}

/** Like `knownSince`, but a foreign account is known only from the first checkpoint with a rate. */
function sinceOf(a: BankHistory, dates: string[]): string | null {
  const since = knownSince(a);
  if (!a.rates) return since;
  const rated = dates.find((d) => a.rates![d] != null) ?? '9999-12-31';
  if (rated === dates[0]) return since;
  return since === null || rated > since ? rated : since;
}

/** Balance at the end of `date`, walked from the known balance through the transactions in between. */
export function balanceAt(a: BankHistory, date: string): number {
  let g = grosze(a.balance);
  for (const d of a.days) {
    if (d.date <= date && d.date > a.balanceDate) g += grosze(d.amount);
    if (d.date > date && d.date <= a.balanceDate) g -= grosze(d.amount);
  }
  return fromGrosze(g);
}

/**
 * First day whose closing balance is known; null when it is known for any day. Before the oldest
 * transaction the balance is a guess, unless walking back gives exactly zero: then the account is new.
 */
export function knownSince(a: BankHistory): string | null {
  if (!a.days.length) return a.balanceDate;
  const before = addDays(a.days[0].date, -1);
  if (grosze(balanceAt(a, before)) === 0) return null;
  return before < a.balanceDate ? before : a.balanceDate;
}

export interface InvestPoint {
  date: string;
  /** Market value of what is held. */
  value: number;
  /** Total result so far, as on the investments screen. */
  pnl: number;
}

/** The last point on or before `date`; nothing held yet means zero. */
export function investAt(points: InvestPoint[], date: string): { value: number; pnl: number } {
  let lo = 0;
  let hi = points.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (points[mid].date <= date) lo = mid + 1;
    else hi = mid;
  }
  return lo ? points[lo - 1] : { value: 0, pnl: 0 };
}

export interface NetPoint {
  date: string;
  /** Bank accounts and deposits; null when some account's balance on that day is not known. */
  bank: number | null;
  /** The part of `bank` on term deposits. */
  deposits: number;
  investments: number;
  total: number | null;
  /** What homes, cars and other things are worth. */
  things: number;
  /** Left of the loans. */
  debt: number;
  /** Total and things less the debt. */
  net: number | null;
}

export interface GrowthRow extends NetPoint {
  bank: number;
  total: number;
  net: number;
  /** Null on the first row, which is where the counting starts. */
  change: number | null;
  saved: number | null;
  gains: number | null;
}

export interface NetWorth {
  points: NetPoint[];
  /** First day with every balance known; null when no day of the year has them all. */
  start: string | null;
  /** Accounts whose balance at the end of the previous year is not known, with the first known day. */
  missing: { name: string; since: string }[];
  change: number | null;
  /** Everything except the investment result: income minus spending that stayed in the counted places. */
  saved: number | null;
  /** Change of the total investment result: price moves, finished sales, dividends, fees. */
  gains: number | null;
  /** The start, then the end of every quarter and the last day. */
  quarters: GrowthRow[];
}

const QUARTER_ENDS = ['03-31', '06-30', '09-30', '12-31'];

/**
 * Savings and investments at every checkpoint and where the growth came from. Gains are the change of
 * the investment result; saved is the rest, so the two always add up to the change to the grosz.
 */
export function netWorth(
  year: number,
  end: string,
  accounts: BankHistory[],
  invest: InvestPoint[],
  loans: { owed: (day: string) => number }[] = [],
  things: (day: string) => number = () => 0,
  deposits: (day: string) => number = () => 0,
): NetWorth {
  const dates = checkpoints(year, end);
  const since = accounts.map((a) => ({ name: a.name, since: sinceOf(a, dates) }));
  const knownFrom = since.reduce<string | null>(
    (max, s) => (s.since !== null && (max === null || s.since > max) ? s.since : max),
    null,
  );
  const rows = dates.map((date) => {
    const known = knownFrom === null || date >= knownFrom;
    const i = investAt(invest, date);
    const kept = grosze(deposits(date));
    const bank = known ? accounts.reduce((s, a) => s + (plnAt(a, date) ?? 0), kept) : null;
    const debt = loans.reduce((s, l) => s + grosze(l.owed(date)), 0);
    const held = grosze(things(date));
    return {
      date,
      bank: bank === null ? null : fromGrosze(bank),
      deposits: fromGrosze(kept),
      investments: fromGrosze(grosze(i.value)),
      total: bank === null ? null : fromGrosze(bank + grosze(i.value)),
      things: fromGrosze(held),
      debt: fromGrosze(debt),
      net: bank === null ? null : fromGrosze(bank + grosze(i.value) + held - debt),
      pnl: grosze(i.pnl),
    };
  });
  const points = rows.map((r) => ({
    date: r.date,
    bank: r.bank,
    deposits: r.deposits,
    investments: r.investments,
    total: r.total,
    things: r.things,
    debt: r.debt,
    net: r.net,
  }));
  const first = rows.findIndex((r) => r.total !== null);
  const missing = since
    .filter((s) => s.since !== null && s.since > dates[0])
    .map((s) => ({ name: s.name, since: s.since! }));
  if (first < 0)
    return { points, start: null, missing, change: null, saved: null, gains: null, quarters: [] };

  const chosen = rows.filter(
    (r, i) => i === first || (i > first && (i === rows.length - 1 || QUARTER_ENDS.includes(r.date.slice(5)))),
  );
  const quarters = chosen.map((r, i) => {
    const prev = chosen[i - 1];
    const base = {
      date: r.date,
      bank: r.bank!,
      deposits: r.deposits,
      investments: r.investments,
      total: r.total!,
      things: r.things,
      debt: r.debt,
      net: r.net!,
    };
    if (!prev) return { ...base, change: null, saved: null, gains: null };
    const change = grosze(r.total!) - grosze(prev.total!);
    const gains = r.pnl - prev.pnl;
    return {
      ...base,
      change: fromGrosze(change),
      saved: fromGrosze(change - gains),
      gains: fromGrosze(gains),
    };
  });
  const a = rows[first];
  const b = rows[rows.length - 1];
  const change = grosze(b.total!) - grosze(a.total!);
  const gains = b.pnl - a.pnl;
  return {
    points,
    start: a.date,
    missing,
    change: fromGrosze(change),
    saved: fromGrosze(change - gains),
    gains: fromGrosze(gains),
    quarters,
  };
}

// ---------------------------------------------------------------- income and spending

export interface MonthSum {
  month: string;
  income: number;
  expenses: number;
}

export interface FlowMonth {
  month: string;
  /** Null when no statement reaches this month. */
  income: number | null;
  expenses: number | null;
  saved: number | null;
  /** Saved part of income; null without income. */
  share: number | null;
  /** The month is still going on. */
  inProgress: boolean;
  /** Statements cover the whole month and it is over: only such months go into averages. */
  complete: boolean;
}

export interface Totals {
  income: number;
  expenses: number;
  saved: number;
  share: number | null;
}

const totalsOf = (months: { income: number | null; expenses: number | null }[]): Totals => {
  const income = months.reduce((s, m) => s + grosze(m.income ?? 0), 0);
  const expenses = months.reduce((s, m) => s + grosze(m.expenses ?? 0), 0);
  return {
    income: fromGrosze(income),
    expenses: fromGrosze(expenses),
    saved: fromGrosze(income - expenses),
    share: ratio(income - expenses, income),
  };
};

/** Whether statements cover the whole month: they start on or before its first day. */
const covered = (month: string, dataStart: string | null) =>
  dataStart !== null && dataStart <= monthStart(month);

/** Income and spending month by month; saved is income minus spending, the same as on Transactions. */
export const flow = (year: number, end: string, dataStart: string | null, sums: MonthSum[]) =>
  flowOver(monthsOf(year, end), end, dataStart, sums);

/** The month of `end` and the 11 before it. */
export function lastYear(end: string): string[] {
  const [year, month] = end.split('-').map(Number) as [number, number];
  return Array.from({ length: 12 }, (_, i) =>
    new Date(Date.UTC(year, month - 12 + i, 1)).toISOString().slice(0, 7),
  );
}

export function flowOver(keys: string[], end: string, dataStart: string | null, sums: MonthSum[]) {
  const by = new Map(sums.map((s) => [s.month, s]));
  const months: FlowMonth[] = keys.map((month) => {
    const last = monthEnd(Number(month.slice(0, 4)), Number(month.slice(5)));
    const has = dataStart !== null && dataStart <= last;
    const inProgress = end < last;
    if (!has)
      return { month, income: null, expenses: null, saved: null, share: null, inProgress, complete: false };
    const s = by.get(month);
    const income = grosze(s?.income ?? 0);
    const expenses = grosze(s?.expenses ?? 0);
    return {
      month,
      income: fromGrosze(income),
      expenses: fromGrosze(expenses),
      saved: fromGrosze(income - expenses),
      share: ratio(income - expenses, income),
      inProgress,
      complete: !inProgress && covered(month, dataStart),
    };
  });
  const complete = months.filter((m) => m.complete);
  const n = complete.length;
  const sum = totalsOf(complete);
  const average = n
    ? {
        months: n,
        from: complete[0].month,
        to: complete[n - 1].month,
        income: fromGrosze(Math.round(grosze(sum.income) / n)),
        expenses: fromGrosze(Math.round(grosze(sum.expenses) / n)),
        saved: fromGrosze(Math.round(grosze(sum.saved) / n)),
        share: sum.share,
      }
    : null;
  const pick = (f: (m: FlowMonth) => number) =>
    complete.reduce<FlowMonth | null>((best, m) => (best === null || f(m) > f(best) ? m : best), null);
  const best = pick((m) => m.saved!);
  const costliest = pick((m) => m.expenses!);
  return {
    months,
    total: totalsOf(months),
    average,
    best: best && { month: best.month, saved: best.saved!, income: best.income!, expenses: best.expenses! },
    costliest: costliest && { month: costliest.month, expenses: costliest.expenses! },
  };
}

// ---------------------------------------------------------------- categories

export interface CategoryMonth {
  categoryId: number | null;
  name: string;
  month: string;
  expenses: number;
}

export interface CategoryRow {
  id: number | null;
  name: string;
  /** Monthly average over the compared months. */
  average: number;
  /** The same months a year earlier; null when statements do not cover them all. */
  previous: number | null;
  change: number | null;
  /** The month still going on, so far. */
  current: number | null;
}

/**
 * Average monthly spending per category over the finished months of the year with statements, against
 * the same months a year earlier. A year earlier counts only when statements cover every one of them.
 */
export function categories(year: number, end: string, dataStart: string | null, rows: CategoryMonth[]) {
  const all = monthsOf(year, end);
  const months = all.filter((m) => covered(m, dataStart) && end >= monthEnd(year, Number(m.slice(5))));
  const current = all.find((m) => end < monthEnd(year, Number(m.slice(5)))) ?? null;
  const earlier = months.map((m) => `${year - 1}${m.slice(4)}`);
  const compared = earlier.length > 0 && earlier.every((m) => covered(m, dataStart));
  const key = (id: number | null) => String(id);
  const out = new Map<
    string,
    { id: number | null; name: string; now: number; before: number; current: number }
  >();
  for (const r of rows) {
    const inNow = months.includes(r.month);
    const inBefore = compared && earlier.includes(r.month);
    const inCurrent = r.month === current;
    if (!inNow && !inBefore && !inCurrent) continue;
    const c = out.get(key(r.categoryId)) ?? { id: r.categoryId, name: r.name, now: 0, before: 0, current: 0 };
    if (inNow) c.now += grosze(r.expenses);
    if (inBefore) c.before += grosze(r.expenses);
    if (inCurrent) c.current += grosze(r.expenses);
    out.set(key(r.categoryId), c);
  }
  const n = months.length;
  const avg = (g: number) => (n ? fromGrosze(Math.round(g / n)) : 0);
  const row = (c: {
    id: number | null;
    name: string;
    now: number;
    before: number;
    current: number;
  }): CategoryRow => {
    const average = avg(c.now);
    const previous = compared ? avg(c.before) : null;
    return {
      id: c.id,
      name: c.name,
      average,
      previous,
      change: previous === null ? null : ratio(average - previous, previous),
      current: current ? fromGrosze(c.current) : null,
    };
  };
  const list = [...out.values()]
    .map(row)
    .sort((a, b) => b.average - a.average || a.name.localeCompare(b.name, 'pl'));
  const sum = (f: (c: { now: number; before: number; current: number }) => number) =>
    [...out.values()].reduce((s, c) => s + f(c), 0);
  return {
    months,
    earlier: compared ? earlier : [],
    current,
    rows: list,
    total: row({
      id: null,
      name: tr('reports.total'),
      now: sum((c) => c.now),
      before: sum((c) => c.before),
      current: sum((c) => c.current),
    }),
  };
}

// ---------------------------------------------------------------- loans

export interface LoanHistory {
  id: number;
  name: string;
  rows: Installment[];
  /** Left to repay at the end of a day. */
  owed: (day: string) => number;
}

export interface LoanYear {
  year: number;
  count: number;
  paid: number;
  interest: number;
  principal: number;
  overpayment: number;
}

/** Installments paid by `end`, summed per calendar year over all loans; overpayments go with their installment. */
export function loanYears(loans: LoanHistory[], end: string) {
  const years = new Map<
    number,
    { count: number; paid: number; interest: number; principal: number; overpayment: number }
  >();
  for (const l of loans) {
    for (const r of l.rows) {
      if (r.date > end) break;
      const y = Number(r.date.slice(0, 4));
      const s = years.get(y) ?? { count: 0, paid: 0, interest: 0, principal: 0, overpayment: 0 };
      s.count++;
      s.paid += grosze(r.payment);
      s.interest += grosze(r.interest);
      s.principal += grosze(r.principal);
      s.overpayment += grosze(r.overpayment);
      years.set(y, s);
    }
  }
  const list: LoanYear[] = [...years.entries()]
    .sort(([a], [b]) => a - b)
    .map(([year, s]) => ({
      year,
      count: s.count,
      paid: fromGrosze(s.paid),
      interest: fromGrosze(s.interest),
      principal: fromGrosze(s.principal),
      overpayment: fromGrosze(s.overpayment),
    }));
  const sum = (f: (y: LoanYear) => number) => fromGrosze(list.reduce((s, y) => s + grosze(f(y)), 0));
  return {
    years: list,
    total: {
      count: list.reduce((s, y) => s + y.count, 0),
      paid: sum((y) => y.paid),
      interest: sum((y) => y.interest),
      principal: sum((y) => y.principal),
      overpayment: sum((y) => y.overpayment),
    },
    loans: loans.map((l) => ({
      id: l.id,
      name: l.name,
      balance: l.owed(end),
      paidCount: l.rows.filter((r) => r.date <= end).length,
    })),
  };
}
