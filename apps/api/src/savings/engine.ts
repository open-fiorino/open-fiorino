import { shiftMonth } from '../common/dates.js';
import { fromGrosze, grosze } from '../common/money.js';

export const BUDGETS = ['envelopes', '503020', 'none'] as const;
export type Budget = (typeof BUDGETS)[number];
export const KINDS = ['need', 'want'] as const;
export type Kind = (typeof KINDS)[number];

/** Payments are a part of any budget; without one they are an add-on. */
export const paysBills = (m: { budget: Budget; bills: boolean }) => m.budget !== 'none' || m.bills;

/** Months from `a` to `b` (`YYYY-MM`); negative when `b` is earlier. */
export function monthsBetween(a: string, b: string): number {
  const n = (m: string) => Number(m.slice(0, 4)) * 12 + Number(m.slice(5, 7)) - 1;
  return n(b) - n(a);
}

const daysIn = (month: string) =>
  new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0)).getUTCDate();

const NEEDS = [
  'mieszkanie',
  'czynsz',
  'rachunki',
  'media',
  'prąd',
  'gaz',
  'woda',
  'internet',
  'telefon',
  'kredyt',
  'rata',
  'ubezpieczenie',
  'jedzenie',
  'spożyw',
  'zakupy',
  'transport',
  'paliwo',
  'dojazd',
  'bilet',
  'zdrowie',
  'apteka',
  'lekarz',
  'szkoła',
  'przedszkole',
  'żłobek',
  'opłaty',
  'podatk',
];

/** A first guess from the category name; everything not clearly needed counts as a want. */
export function guessKind(name: string): Kind {
  const n = name.toLowerCase();
  return NEEDS.some((w) => n.includes(w)) ? 'need' : 'want';
}

export interface Ratio {
  needs: number;
  wants: number;
}

export interface Split {
  income: number;
  needs: number;
  wants: number;
  /** Income minus needs and wants, so the three always add up to the income. */
  saved: number;
  plan: { needs: number; wants: number; saved: number };
}

/**
 * A period under 50/30/20. Spending without a category counts as a want until it gets one.
 * The plan is the ratio of the income, in cents; saving gets the rest, so it adds up too.
 */
export function split(income: number, spending: { kind: Kind | null; spent: number }[], ratio: Ratio): Split {
  const sum = (k: Kind) =>
    spending.filter((s) => (s.kind ?? 'want') === k).reduce((t, s) => t + grosze(s.spent), 0);
  const i = grosze(income);
  const needs = sum('need');
  const wants = sum('want');
  const planNeeds = Math.round((i * ratio.needs) / 100);
  const planWants = Math.round((i * ratio.wants) / 100);
  return {
    income: fromGrosze(i),
    needs: fromGrosze(needs),
    wants: fromGrosze(wants),
    saved: fromGrosze(i - needs - wants),
    plan: {
      needs: fromGrosze(planNeeds),
      wants: fromGrosze(planWants),
      saved: fromGrosze(i - planNeeds - planWants),
    },
  };
}

export interface MonthShare {
  month: string;
  income: number;
  saved: number;
  /** Saved ÷ income; null when nothing came in. */
  share: number | null;
  inProgress: boolean;
}

/** The share of the income saved in each of the `n` months up to `last`, oldest first. */
export function shares(
  rows: { month: string; income: number; expenses: number }[],
  last: string,
  current: string,
  n = 6,
): MonthShare[] {
  return Array.from({ length: n }, (_, i) => {
    const month = shiftMonth(last, i - n + 1);
    const r = rows.find((x) => x.month === month);
    const income = grosze(r?.income ?? 0);
    const saved = income - grosze(r?.expenses ?? 0);
    return {
      month,
      income: fromGrosze(income),
      saved: fromGrosze(saved),
      share: income > 0 ? Math.round((saved / income) * 1000) / 1000 : null,
      inProgress: month === current,
    };
  });
}

export interface JarInput {
  /** Null: no goal. */
  target: number | null;
  /** The amount of every month, the present one included. */
  monthly: number;
  /** `YYYY-MM` */
  start: string;
  /** `YYYY-MM`; null: no date. */
  due: string | null;
  initial: number;
  /** What it has at the end of the month, with its amount. */
  saved: number;
}

export interface JarStatus {
  /** Missing to the goal; null without one. */
  left: number | null;
  done: boolean;
  /** The month the goal is reached at this pace; null once reached, without a goal and without a monthly amount. */
  finish: string | null;
  /** Months after the due month the goal is reached at this pace; 0 when on time. */
  late: number;
  /** The due month has passed and money is still missing. */
  overdue: boolean;
  /** What to save each month from the next one to make the due month, up to full 10 zł; null when not late. */
  needed: number | null;
}

/** How a jar is doing in `month`. */
export function jarStatus(j: JarInput, month: string): JarStatus {
  if (j.target === null)
    return { left: null, done: false, finish: null, late: 0, overdue: false, needed: null };
  const left = Math.max(0, grosze(j.target) - grosze(j.saved));
  if (left === 0) return { left: 0, done: true, finish: null, late: 0, overdue: false, needed: null };
  const monthly = grosze(j.monthly);
  const finish = monthly > 0 ? shiftMonth(month, Math.ceil(left / monthly)) : null;
  if (j.due === null)
    return { left: fromGrosze(left), done: false, finish, late: 0, overdue: false, needed: null };
  const available = monthsBetween(month, j.due);
  const late = finish === null ? Math.max(1, -available) : Math.max(0, monthsBetween(j.due, finish));
  return {
    left: fromGrosze(left),
    done: false,
    finish,
    late,
    overdue: available <= 0,
    needed: late > 0 && available > 0 ? Math.ceil(left / available / 1000) * 10 : null,
  };
}

export const WEEKS = 52;
/** 10 zł in the first week, 20 zł in the second, … 520 zł in the 52nd; reversed when counting down. */
export const weekAmount = (week: number, down: boolean) => (down ? WEEKS + 1 - week : week) * 10;
/** 10 + 20 + … + 520. */
export const WEEKS_TOTAL = (WEEKS * (WEEKS + 1) * 10) / 2;

/** The challenge week of `day` from a start date; 0 before the start, over 52 after the end. */
function weekOf(start: string, day: string): number {
  return Math.floor((Date.parse(day) - Date.parse(start)) / (7 * 86_400_000)) + 1;
}

export function week52(start: string, down: boolean, done: number[], day: string) {
  const week = Math.max(0, weekOf(start, day));
  const current = week >= 1 && week <= WEEKS ? week : null;
  return {
    week: current,
    amount: current ? weekAmount(current, down) : null,
    done: current !== null && done.includes(current),
    finished: week > WEEKS,
    saved: done.reduce((s, w) => s + weekAmount(w, down), 0),
    weeksDone: done.length,
    total: WEEKS_TOTAL,
  };
}

/**
 * "Pay yourself first": the share of this month's income to put aside, from the payday on.
 * The amount is rounded down to the grosz.
 */
export function payFirst(
  income: number,
  percent: number,
  payday: number,
  day: string,
  doneMonth: string | null,
) {
  const month = day.slice(0, 7);
  const due = Number(day.slice(8, 10)) >= Math.min(payday, daysIn(month));
  return {
    income,
    amount: fromGrosze(Math.floor((grosze(income) * percent) / 100)),
    due,
    done: doneMonth === month,
  };
}

/**
 * The way to a goal for a picture: `path` is what a jar had at its start and at the end of each month since,
 * in grosze. Gives the share of the goal at each point and the month the goal was first reached.
 */
export function goalWay(path: number[], target: number, start: string) {
  const goal = grosze(target);
  const reached = path.findIndex((x) => x >= goal);
  return {
    shares: path.map((x) => (goal > 0 ? Math.round((x / goal) * 10_000) / 10_000 : 0)),
    reached: reached < 0 ? null : shiftMonth(start, Math.max(0, reached - 1)),
  };
}
