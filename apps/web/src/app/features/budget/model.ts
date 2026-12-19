import { addMonths, type FlowItem } from '../../ui';

export interface CategoryRow {
  id: number | null;
  name: string;
  amount: number;
  /** Average of up to 3 months before; null without them. */
  usual: number | null;
}
export interface PayeeRow {
  name: string;
  amount: number;
  count: number;
}

/** From `budget?month=2026-12`. */
export interface Budget {
  month: string;
  /** Last day the numbers cover. */
  day: string;
  income: number;
  expenses: number;
  saved: number;
  spending: { current: number[]; previous: number[] | null };
  usual: number | null;
  usualMonths: number;
  balance: number | null;
  /** Months the money would last at the usual spending. */
  cushion: number | null;
  flow: { month: string; income: number | null; expenses: number | null; saved: number | null }[];
  categories: CategoryRow[];
  payees: PayeeRow[];
  sources: PayeeRow[];
}

export const daysIn = (month: string) => {
  const [y, m] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
};

/**
 * Lines of the spending chart: this month up to today, then on at the usual daily rate, over the month before.
 * A shorter month before stays flat at its end.
 */
export function spendingLines(b: Budget) {
  const n = daysIn(b.month);
  const known = b.spending.current;
  const last = known.at(-1) ?? 0;
  const daily = b.usual === null ? null : b.usual / n;
  const length = daily === null ? known.length : n;
  const at = (i: number) => `${b.month}-${String(i + 1).padStart(2, '0')}`;
  const before = b.spending.previous;
  return {
    dates: Array.from({ length }, (_, i) => at(i)),
    values: Array.from({ length }, (_, i) => known[i] ?? last + (daily ?? 0) * (i - known.length + 1)),
    previous: before && Array.from({ length }, (_, i) => before[Math.min(i, before.length - 1)]!),
    ahead: known.length < length,
  };
}

/** Spending against the same day of the month before; null without that month. */
export function againstPrevious(b: Budget): number | null {
  const before = b.spending.previous;
  if (!before?.length) return null;
  const i = b.spending.current.length - 1;
  return (b.spending.current[i] ?? 0) - before[Math.min(i, before.length - 1)]!;
}

const REST = 'Pozostałe';

/** The biggest rows and the rest as one. */
export function top<T extends { name: string; amount: number }>(rows: T[], n: number) {
  const shown = rows.filter((r) => r.amount > 0);
  if (shown.length <= n + 1) return shown.map((r) => ({ name: r.name, value: r.amount }));
  const rest = shown.slice(n).reduce((s, r) => s + r.amount, 0);
  return [
    ...shown.slice(0, n).map((r) => ({ name: r.name, value: r.amount })),
    { name: REST, value: Math.round(rest * 100) / 100 },
  ];
}

/** Both sides of the flow add up: what was not spent is kept, what was missing came from savings. */
export function flowSides(b: Budget, n = 6): { sources: FlowItem[]; uses: FlowItem[] } {
  const listed = b.sources.reduce((s, r) => s + r.amount, 0);
  const other = Math.round((b.income - listed) * 100) / 100;
  const sources: FlowItem[] = top(
    other > 0.005 ? [...b.sources, { name: 'Inne wpływy', amount: other, count: 0 }] : b.sources,
    n,
  );
  const uses: FlowItem[] = top(b.categories, n);
  if (b.saved > 0) uses.push({ name: 'Odłożone', value: b.saved, kept: true });
  if (b.saved < 0) sources.push({ name: 'Z oszczędności', value: -b.saved });
  return { sources, uses };
}

/** Names of months after "w". */
const IN_MONTH = [
  'styczniu',
  'lutym',
  'marcu',
  'kwietniu',
  'maju',
  'czerwcu',
  'lipcu',
  'sierpniu',
  'wrześniu',
  'październiku',
  'listopadzie',
  'grudniu',
];
/** `w listopadzie`, `we wrześniu` */
export const inMonth = (month: string) => {
  const name = IN_MONTH[Number(month.slice(5, 7)) - 1]!;
  return `${name === 'wrześniu' ? 'we' : 'w'} ${name}`;
};
export const before = (month: string) => addMonths(month, -1);
