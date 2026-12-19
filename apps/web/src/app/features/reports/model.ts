import type { Budget, SplitTotals } from '../savings/model';
import { type Bar, type CompareRow, longMonth, money, type Option, percent, shortDay } from '../../ui';

export type Tab = 'wplywy' | 'kategorie' | 'majatek' | 'kredyty' | 'rok';

export const TABS: Option<Tab>[] = [
  { value: 'wplywy', label: 'Wpływy i wydatki' },
  { value: 'kategorie', label: 'Kategorie' },
  { value: 'majatek', label: 'Majątek' },
  { value: 'kredyty', label: 'Kredyty' },
  { value: 'rok', label: 'Rok w pigułce' },
];

export interface NetPoint {
  date: string;
  bank: number | null;
  investments: number;
  total: number | null;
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
}
export interface LoanYear {
  year: number;
  count: number;
  paid: number;
  interest: number;
  principal: number;
  overpayment: number;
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
  };
  flow: {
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
  };
  categories: {
    months: string[];
    earlier: string[];
    current: string | null;
    rows: CategoryRow[];
    total: CategoryRow;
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
    best: Report['flow']['best'];
    costliest: Report['flow']['costliest'];
    typical: number | null;
    change: number | null;
    gains: number | null;
    interest: number | null;
  };
}

const SHORT = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];
const LONG = [
  'styczeń',
  'luty',
  'marzec',
  'kwiecień',
  'maj',
  'czerwiec',
  'lipiec',
  'sierpień',
  'wrzesień',
  'październik',
  'listopad',
  'grudzień',
];
/** `31 gru` */
export const dayMonth = (iso: string) => `${Number(iso.slice(8, 10))} ${SHORT[Number(iso.slice(5, 7)) - 1]}`;
export const shortMonth = (key: string) => SHORT[Number(key.slice(5, 7)) - 1];
export const monthOnly = (key: string) => LONG[Number(key.slice(5, 7)) - 1];
/** `styczeń–listopad` within one year; one month alone when they are equal. */
export const monthRange = (from: string, to: string) =>
  from === to ? monthOnly(from) : `${monthOnly(from)}–${monthOnly(to)}`;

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
  const f = (x: number, sign = false) => money(x / 1000, { digits: 1, sign, currency: 'tys.' });
  return [
    {
      label: dayMonth(first.date),
      name: `Stan na ${shortDay(first.date)}`,
      value: first.total,
      tone: 'muted',
      text: f(first.total),
    },
    {
      label: 'Odłożone',
      name: 'Odłożone z wpływów',
      value: net.saved,
      base: first.total,
      tone: 'soft',
      text: f(net.saved, true),
    },
    {
      label: 'Zyski',
      name: 'Zyski z inwestycji',
      value: net.gains,
      base: first.total + net.saved,
      tone: 'soft',
      text: f(net.gains, true),
    },
    { label: dayMonth(end), name: `Stan na ${shortDay(end)}`, value: last.total, text: f(last.total) },
  ];
}

export function loanBars(years: LoanYear[], year: number, inProgress: boolean): Bar[] {
  return years.map((y) => ({
    label: String(y.year),
    name: `Rok ${y.year}`,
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
  }));
}

/** Plain sentence for the accounts the report leaves out, or empty. */
export function skippedText(s: Report['skipped']): string {
  const parts: string[] = [];
  if (s.balanceOnly) parts.push(`konta i kredyty widziane tylko jako saldo (${s.balanceOnly})`);
  if (s.otherCurrency)
    parts.push(`konta w innej walucie bez kursu NBP w sumie oszczędności (${s.otherCurrency})`);
  if (s.noBalance) parts.push(`konta bez salda w sumie oszczędności (${s.noBalance})`);
  if (s.noRate) parts.push(`transakcje bez kursu NBP we wpływach i wydatkach (${s.noRate})`);
  if (s.duplicates) parts.push(`możliwe duplikaty, o których jeszcze nie zdecydowano (${s.duplicates})`);
  return parts.length ? `Raport pomija ${parts.join(', ')}.` : '';
}
