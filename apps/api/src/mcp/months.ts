import { round2 } from '../common/money.js';
import { tr } from '../i18n/texts.js';

/** Expenses and income of one month, as the bank list sums them. */
export interface MonthRow {
  /** YYYY-MM */
  month: string;
  expenses: number;
  income: number;
  count: number;
}

export type MonthKind = 'expense' | 'income';

export interface MonthSums {
  year: number;
  kind: MonthKind;
  /** All twelve months; `value` is null for months still ahead, `previous` when there is no year before. */
  months: { month: string; value: number | null; previous: number | null }[];
  total: number;
  /** Null when the year before was not asked for or has no expense or income at all. */
  previousTotal: number | null;
  /** Last day counted while the year is still going on. */
  through: string | null;
  transactions: number;
}

/** Numbers of an answer drawn as bars per month and listed in a table; one series per year. */
export interface Chart {
  title: string;
  /** YYYY-MM of every column. */
  months: string[];
  series: { name: string; values: (number | null)[] }[];
  /** Last day counted when the last month with data is still going on. */
  through?: string;
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Sums per month of `year`, beside the same months of the year before when `compare` is set. */
export function monthSums(
  rows: MonthRow[],
  year: number,
  kind: MonthKind,
  compare: boolean,
  today: string,
): MonthSums {
  const pick = (r: MonthRow | undefined) => (r ? (kind === 'expense' ? r.expenses : r.income) : 0);
  const at = new Map(rows.map((r) => [r.month, r]));
  const thisMonth = today.slice(0, 7);
  const before = rows.filter((r) => r.month.startsWith(`${year - 1}-`));
  const hasBefore = compare && before.some((r) => r.expenses > 0 || r.income > 0);
  const months = Array.from({ length: 12 }, (_, i) => {
    const month = `${year}-${pad(i + 1)}`;
    return {
      month,
      value: month > thisMonth ? null : round2(pick(at.get(month))),
      previous: hasBefore ? round2(pick(at.get(`${year - 1}-${pad(i + 1)}`))) : null,
    };
  });
  return {
    year,
    kind,
    months,
    total: round2(months.reduce((s, m) => s + (m.value ?? 0), 0)),
    previousTotal: hasBefore ? round2(months.reduce((s, m) => s + (m.previous ?? 0), 0)) : null,
    through: today.slice(0, 4) === String(year) ? today : null,
    transactions: rows.filter((r) => r.month.startsWith(`${year}-`)).reduce((s, r) => s + r.count, 0),
  };
}

/** The chart saved with an answer: what was counted, this year and the year before when known; none before the year starts. */
export function monthChart(s: MonthSums, words?: string): Chart | undefined {
  if (s.months.every((m) => m.value === null)) return undefined;
  const what = s.kind === 'expense' ? tr('mcp.sourceSpending') : tr('mcp.sourceIncome');
  return {
    title: words ? tr('mcp.sourceMonthly', { what, words }) : tr('mcp.sourceMonthlyAll', { what }),
    months: s.months.map((m) => m.month),
    series: [
      { name: String(s.year), values: s.months.map((m) => m.value) },
      ...(s.previousTotal === null
        ? []
        : [{ name: String(s.year - 1), values: s.months.map((m) => m.previous) }]),
    ],
    ...(s.through && { through: s.through }),
  };
}
