import type { Budget, SplitTotals } from '../savings/model';
import {
  type Bar,
  type CompareRow,
  longMonth,
  money,
  monthName,
  type Option,
  percent,
  day,
  dayMonth,
  shortMonth,
  envelopeColor,
} from '../../ui';
import { tr } from '../../core/i18n';

export type Tab = 'flow' | 'categories' | 'wealth' | 'loans' | 'year';

export const TABS: Option<Tab>[] = [
  { value: 'flow', label: tr('reports.tabFlow') },
  { value: 'categories', label: tr('reports.tabCategories') },
  { value: 'wealth', label: tr('reports.tabWealth') },
  { value: 'loans', label: tr('reports.tabLoans') },
  { value: 'year', label: tr('reports.tabYear') },
];

/** The tabs of a household: without a budget there are no categories. */
export function tabsOf(budgeting: boolean): Option<Tab>[] {
  return budgeting ? TABS : TABS.filter((t) => t.value !== 'categories');
}

/** The tab asked for in the address when the household has it, else the wealth. */
export function tabOf(asked: string, budgeting: boolean): Tab {
  return tabsOf(budgeting).find((t) => t.value === asked)?.value ?? 'wealth';
}

export interface NetPoint {
  date: string;
  bank: number | null;
  /** The part of `bank` on term deposits. */
  deposits: number;
  investments: number;
  total: number | null;
  /** What homes, cars and other things are worth. */
  things: number;
  /** Left of the loans, and the total with things without it. */
  debt: number;
  net: number | null;
}
export interface GrowthRow {
  date: string;
  bank: number;
  investments: number;
  total: number;
  change: number | null;
  saved: number | null;
  gains: number | null;
}
export interface FlowMonth {
  month: string;
  income: number | null;
  expenses: number | null;
  saved: number | null;
  share: number | null;
  inProgress: boolean;
  complete: boolean;
}
export interface CategoryRow {
  id: number | null;
  name: string;
  average: number;
  previous: number | null;
  change: number | null;
  current: number | null;
  /** The colour of its envelope; null without one. */
  color: number | null;
}
export interface LoanYear {
  year: number;
  count: number;
  paid: number;
  interest: number;
  principal: number;
  overpayment: number;
}

export interface Flow {
  months: FlowMonth[];
  total: { income: number; expenses: number; saved: number; share: number | null };
  average: {
    months: number;
    from: string;
    to: string;
    income: number;
    expenses: number;
    saved: number;
    share: number | null;
  } | null;
  best: { month: string; saved: number; income: number; expenses: number } | null;
  costliest: { month: string; expenses: number } | null;
}

export interface Report {
  year: number;
  end: string;
  inProgress: boolean;
  years: number[];
  dataStart: string | null;
  skipped: {
    balanceOnly: number;
    otherCurrency: number;
    noBalance: number;
    noRate: number;
    duplicates: number;
  };
  method: {
    budget: Budget;
    ratio: { needs: number; wants: number };
    addOns: { jars: boolean; payFirst: boolean; week52: boolean };
    split: SplitTotals | null;
  };
  net: {
    points: NetPoint[];
    start: string | null;
    missing: { name: string; since: string }[];
    change: number | null;
    saved: number | null;
    gains: number | null;
    quarters: GrowthRow[];
    /** The newest quarter of the index a home was carried with at the end, as `2026-Q2`; null without an estimate. */
    estimate: string | null;
    /** Whether the net wealth card has something to show. */
    shareable: boolean;
  };
  flow: Flow;
  /** The last 12 months; null for a year other than the present one. */
  rolling: Flow | null;
  /** Savings and investments without PPK, and the usual spending of a month (of `months` full ones); null in earlier years. */
  runway: { have: number; spending: number | null; months: number } | null;
  categories: {
    months: string[];
    earlier: string[];
    current: string | null;
    rows: CategoryRow[];
    total: Omit<CategoryRow, 'color'>;
  };
  loans: {
    years: LoanYear[];
    total: Omit<LoanYear, 'year'>;
    loans: { id: number; name: string; balance: number; paidCount: number }[];
    year: LoanYear | null;
  };
  summary: {
    saved: number | null;
    share: number | null;
    previousShare: number | null;
    best: Flow['best'];
    costliest: Flow['costliest'];
    typical: number | null;
    change: number | null;
    gains: number | null;
    interest: number | null;
  };
}

/** `styczeń–listopad` within one year; one month alone when they are equal. */
export const monthRange = (from: string, to: string) =>
  from === to ? monthName(from) : `${monthName(from)}–${monthName(to)}`;

/** Income as an outlined bar with spending inside it; no data stays empty. */
export function flowBars(months: FlowMonth[]): Bar[] {
  return months.map((m) => ({
    label: shortMonth(m.month),
    name: longMonth(m.month),
    value: m.income,
    part: m.expenses,
    pending: m.inProgress,
  }));
}

export function shareBars(months: FlowMonth[]): Bar[] {
  return months.map((m) => ({
    label: shortMonth(m.month),
    name: longMonth(m.month),
    value: m.share,
    pending: m.inProgress,
  }));
}

/** Start, the two parts of the growth floating on top of each other, and the end. */
export function growthBars(net: Report['net'], end: string): Bar[] {
  const first = net.quarters[0];
  const last = net.quarters.at(-1);
  if (!first || !last || net.saved === null || net.gains === null) return [];
  const f = (x: number, sign = false) =>
    money(x / 1000, { digits: 1, sign, currency: tr('reports.thousands') });
  return [
    {
      label: dayMonth(first.date),
      name: tr('reports.stateOn', { date: day(first.date) }),
      value: first.total,
      tone: 'muted',
      text: f(first.total),
    },
    {
      label: tr('common.saved'),
      name: tr('reports.savedFromIncome'),
      value: net.saved,
      base: first.total,
      tone: 'soft',
      text: f(net.saved, true),
    },
    {
      label: tr('reports.gains'),
      name: tr('reports.investmentGains'),
      value: net.gains,
      base: first.total + net.saved,
      tone: 'soft',
      text: f(net.gains, true),
    },
    {
      label: dayMonth(end),
      name: tr('reports.stateAtEnd', { end: day(end) }),
      value: last.total,
      text: f(last.total),
    },
  ];
}

export function loanBars(years: LoanYear[], year: number, inProgress: boolean): Bar[] {
  return years.map((y) => ({
    label: String(y.year),
    name: tr('reports.yearNumber', { year: y.year }),
    value: y.paid,
    part: y.interest,
    pending: inProgress && y.year === year,
  }));
}

export function categoryRows(rows: CategoryRow[]): CompareRow[] {
  return rows.map((r) => ({
    name: r.name,
    value: r.average,
    previous: r.previous,
    note: r.change === null ? '' : percent(r.change, { sign: true, digits: 0 }),
    ...(r.color === null ? {} : { color: envelopeColor(r.color) }),
  }));
}

/** Plain sentence for the accounts the report leaves out, or empty. */
export function skippedText(s: Report['skipped']): string {
  const parts: string[] = [];
  if (s.balanceOnly) parts.push(tr('reports.skipBalanceOnly', { balanceOnly: s.balanceOnly }));
  if (s.otherCurrency) parts.push(tr('reports.skipCurrency', { otherCurrency: s.otherCurrency }));
  if (s.noBalance) parts.push(tr('reports.skipNoBalance', { noBalance: s.noBalance }));
  if (s.noRate) parts.push(tr('reports.skipNoRate', { noRate: s.noRate }));
  if (s.duplicates) parts.push(tr('reports.skipDuplicates', { duplicates: s.duplicates }));
  return parts.length ? tr('reports.skips', { parts: parts.join(', ') }) : '';
}
