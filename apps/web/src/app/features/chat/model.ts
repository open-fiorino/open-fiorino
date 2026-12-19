import { type Bar, day, longMonth, monthName, plural, shortMonth } from '../../ui';
import { tr } from '../../core/i18n';

export interface Status {
  enabled: boolean;
  model: string | null;
  consent: boolean;
  perDay: number;
  used: number;
  maxQuestion: number;
}

export interface Source {
  label: string;
  link: string;
  from?: string;
  to?: string;
  count?: number;
}

/** Month sums a tool gave for an answer; the first series is the year asked about. */
export interface Chart {
  title: string;
  months: string[];
  series: { name: string; values: (number | null)[] }[];
  through?: string;
}

export interface Message {
  id: number;
  role: 'user' | 'assistant';
  text: string;
  sources: Source[];
  chart: Chart | null;
  createdAt: string;
}

export interface Thread {
  id: number;
  title: string;
  messages: Message[];
}

export interface ThreadItem {
  id: number;
  title: string;
  updatedAt: string;
  questions: number;
}

export const PROMPTS = [
  tr('chat.suggestSpentMonth'),
  tr('chat.suggestEnvelopes'),
  tr('chat.suggestLoan'),
  tr('chat.suggestBalances'),
  tr('chat.suggestYearCompare'),
];

/** Lines of an answer, without empty ones; the answer is plain text. */
export const paragraphs = (text: string) =>
  text
    .split('\n')
    .map((l) => l.trim())
    .filter(Boolean);

/** Period of a source in words: one day, a range, or from/until a date. */
export function period(s: Source): string {
  if (s.from && s.to) return s.from === s.to ? day(s.from) : `${day(s.from)} – ${day(s.to)}`;
  if (s.from) return tr('chat.since', { from: day(s.from) });
  if (s.to) return tr('chat.until', { to: day(s.to) });
  return s.count === undefined ? tr('chat.asOfToday') : tr('chat.wholePeriod');
}

/** "Okres · liczba transakcji" under a source of an answer. */
export function sourceText(s: Source): string {
  const parts = [period(s)];
  if (s.count !== undefined) parts.push(plural(s.count, 'common.transactionCount'));
  return parts.join(' · ');
}

export function usageText(s: Status): string {
  const left = Math.max(s.perDay - s.used, 0);
  return tr('chat.questionsLeft', { count: plural(left, 'chat.questionCount'), perDay: s.perDay });
}

/** A source link split for `routerLink` and `queryParams`. */
export function route(link: string): { path: string; query: Record<string, string> } {
  const [path, query = ''] = link.split('?');
  return { path, query: Object.fromEntries(new URLSearchParams(query)) };
}

/** The month still going on, if the chart counts only part of it. */
const pendingMonth = (c: Chart) => c.through?.slice(0, 7) ?? null;

/** One column per month; the year before as a muted bar beside, when the chart has it. */
export function chartBars(c: Chart): Bar[] {
  const [now, before] = c.series;
  return c.months.map((m, i) => ({
    label: shortMonth(m),
    name: longMonth(m),
    value: now.values[i],
    pending: m === pendingMonth(c) && now.values[i] !== null,
    ...(before && { previous: before.values[i] }),
  }));
}

export interface ChartRow {
  month: string;
  values: (number | null)[];
  /** This year less the year before; null without both. */
  diff: number | null;
}

const add = (xs: (number | null)[]) => Math.round(xs.reduce<number>((s, x) => s + (x ?? 0), 0) * 100) / 100;

const span = (first: string, last: string) =>
  first === last ? monthName(first) : `${monthName(first)} – ${monthName(last)}`;

/** Months counted so far, each with its difference, and a total over the same months of every year. */
export function chartTable(c: Chart): { rows: ChartRow[]; total: ChartRow & { change: number | null } } {
  const counted = c.months.flatMap((m, i) => (c.series[0].values[i] === null ? [] : [i]));
  const diff = (v: (number | null)[]) =>
    v.length > 1 && v[0] !== null && v[1] !== null ? Math.round((v[0] - v[1]) * 100) / 100 : null;
  const rows = counted.map((i) => {
    const m = c.months[i];
    const values = c.series.map((s) => s.values[i]);
    const label =
      m === pendingMonth(c)
        ? tr('chat.monthInProgress', { month: monthName(m), through: day(c.through!) })
        : monthName(m);
    return { month: label, values, diff: diff(values) };
  });
  const sums = c.series.map((s) => add(counted.map((i) => s.values[i])));
  const all = counted.length === c.months.length;
  const total = diff(sums);
  return {
    rows,
    total: {
      month:
        all || !counted.length
          ? tr('common.total')
          : tr('chat.totalSpan', { months: span(c.months[counted[0]], c.months[counted.at(-1)!]) }),
      values: sums,
      diff: total,
      change: total !== null && sums[1] ? total / sums[1] : null,
    },
  };
}
