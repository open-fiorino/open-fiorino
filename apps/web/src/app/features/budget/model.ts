import { addMonths, daysIn, envelopeColor, type FlowItem, inMonthNamed, type RingSlice } from '../../ui';
import { tr } from '../../core/i18n';

/** Where spending went: regular payments, an envelope, no envelope, or purchases hidden from the person. */
export interface GroupRow {
  id: string;
  envelopeId: number | null;
  name: string;
  /** Its place on the list of envelope colours; null is grey. */
  color: number | null;
  amount: number;
  /** Part of the spending of the month, 0 to 1. */
  share: number;
  /** Average of up to 3 months before; null without them. */
  usual: number | null;
  shops: PayeeRow[];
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
  groups: GroupRow[];
  /** Money put into jars this month; it is not spending. */
  jars: number;
  payees: PayeeRow[];
  sources: PayeeRow[];
}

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

const REST = tr('budget.other');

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

/** More colours than this cannot be told apart. */
const IN_RING = 8;

/**
 * Slices of the ring: at most eight envelopes in their own order, the smallest others together in grey. The order never
 * follows the amounts, as neighbouring colours were chosen for it.
 */
export function ring(groups: GroupRow[]): RingSlice[] {
  const spent = groups.filter((g) => g.amount > 0);
  const coloured = spent.filter((g) => g.color !== null);
  const kept = new Set(
    [...coloured]
      .sort((a, b) => b.amount - a.amount)
      .slice(0, IN_RING)
      .map((g) => g.id),
  );
  const slices = spent
    .filter((g) => g.color === null || kept.has(g.id))
    .map((g) => ({ key: g.id, name: g.name, share: g.share, color: envelopeColor(g.color) }));
  const rest = coloured.filter((g) => !kept.has(g.id)).reduce((s, g) => s + g.share, 0);
  return rest > 0 ? [...slices, { key: 'rest', name: REST, share: rest, color: 'var(--field)' }] : slices;
}

/** Both sides of the flow add up: what was not spent is kept, what was missing came from savings. */
export function flowSides(b: Budget, n = 6): { sources: FlowItem[]; uses: FlowItem[] } {
  const listed = b.sources.reduce((s, r) => s + r.amount, 0);
  const other = Math.round((b.income - listed) * 100) / 100;
  const sources: FlowItem[] = top(
    other > 0.005 ? [...b.sources, { name: tr('budget.otherIncome'), amount: other, count: 0 }] : b.sources,
    n,
  );
  const uses: FlowItem[] = top(
    [...b.groups].sort((x, y) => y.amount - x.amount),
    n,
  );
  if (b.saved > 0) uses.push({ name: tr('common.saved'), value: b.saved, kept: true });
  if (b.saved < 0) sources.push({ name: tr('budget.fromSavings'), value: -b.saved });
  return { sources, uses };
}

/** `w listopadzie`, `we wrześniu` */
export const inMonth = (month: string) => inMonthNamed(Number(month.slice(5, 7)) - 1);
export const before = (month: string) => addMonths(month, -1);
