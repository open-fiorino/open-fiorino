import { capital, longMonth, money, shortMonth, weekday } from '../../ui';
import { amountsHidden, MARK } from '../../core/amounts';
import { locale, tr } from '../../core/i18n';

export type Cycle = 'monthly' | 'bimonthly' | 'quarterly' | 'yearly';
export type BillKind = 'payment' | 'income';
export type EventKind = 'payment' | 'income' | 'price' | 'loan';

export const CYCLES: { value: Cycle; label: string }[] = [
  { value: 'monthly', label: tr('bills.monthly') },
  { value: 'bimonthly', label: tr('bills.bimonthly') },
  { value: 'quarterly', label: tr('bills.quarterly') },
  { value: 'yearly', label: tr('bills.yearly') },
];
export const cycleLabel = (c: Cycle) => CYCLES.find((x) => x.value === c)?.label ?? '';

/** The word next to the shape, so the kind never depends on the shape or colour alone. */
export const EVENT_WORDS: Record<EventKind, string> = {
  payment: tr('bills.payment'),
  price: tr('bills.priceChange'),
  income: tr('bills.income'),
  loan: tr('bills.loanInstallment'),
};

export interface CalendarEvent {
  date: string;
  kind: EventKind;
  name: string;
  amount: number;
  account: string | null;
  billId: number | null;
  loanId: number | null;
  estimated: boolean;
  previous: number | null;
  principal: number | null;
  interest: number | null;
}

export interface BillView {
  id: number;
  name: string;
  kind: BillKind;
  cycle: Cycle;
  pattern: string;
  /** Its amount changes every time; `set` is then the usual one. */
  varies: boolean;
  anchor: string;
  set: number;
  /** Average of the last three charges. */
  average: number | null;
  amount: number;
  estimated: boolean;
  previous: number | null;
  next: string;
  lastCharge: string | null;
  missed: string | null;
  monthly: number;
  yearly: number;
  accountId: number | null;
  account: string | null;
  categoryId: number | null;
  category: string | null;
}

export interface Proposal {
  name: string;
  kind: BillKind;
  amount: number;
  estimated: boolean;
  previous: number | null;
  cycle: Cycle;
  anchor: string;
  next: string;
  pattern: string;
  accountId: number;
  account: string | null;
  categoryId: number | null;
  category: string | null;
  charges: { date: string; amount: number }[];
  /** Every transaction it was found from. */
  txIds: number[];
}

export interface Overview {
  day: string;
  from: string;
  to: string;
  bills: BillView[];
  proposals: Proposal[];
  events: CalendarEvent[];
  warnings: {
    prices: { billId: number; name: string; previous: number; amount: number; next: string }[];
  };
  totals: {
    payments: number;
    monthly: number;
    yearly: number;
    upcoming: { count: number; amount: number };
    incoming: number;
  };
  balance: Balance | null;
  canChange: boolean;
}

/** Money on the household accounts over the next 30 days. */
export interface Balance {
  start: number;
  /** Usual spending a day besides the regular payments. */
  everyday: number;
  /** Accounts left out, because their balance is not known. */
  skipped: number;
  days: { date: string; planned: number; likely: number }[];
}

/** The lowest point of the forecast. */
export const lowest = (b: Balance) => b.days.reduce((min, d) => (d.likely < min.likely ? d : min));

export interface CalendarDay {
  date: string;
  /** Day of the month. */
  n: number;
  /** `Pn` on Mondays, so weeks stand out; empty otherwise. */
  week: string;
  weekend: boolean;
  events: CalendarEvent[];
  /** The kind that the day's mark shows: a price change or a loan before a plain payment. */
  kind: EventKind | null;
  /** Outgoing minus incoming of the day, signed. */
  net: number;
  label: string;
}

const DAY = 86_400_000;
const RANK: EventKind[] = ['price', 'loan', 'payment', 'income'];

const utc = (iso: string) => new Date(`${iso}T00:00:00Z`);
export const signed = (e: Pick<CalendarEvent, 'kind' | 'amount'>) =>
  e.kind === 'income' ? e.amount : -e.amount;

/** What fits under a day in the calendar: `−50`, `+12,9 tys.` */
export function shortAmount(x: number): string {
  const a = Math.abs(x);
  const sign = x < 0 ? '−' : '+';
  if (amountsHidden()) return sign + MARK;
  if (a >= 1000)
    return tr('bills.thousands', {
      sign,
      amount: (Math.round(a / 100) / 10).toLocaleString(locale(), {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
      }),
    });
  return `${sign}${Math.round(a)}`;
}

/** Every day from `from` to `to` with its events, and a sentence for a screen reader. */
export function calendarDays(from: string, to: string, events: CalendarEvent[]): CalendarDay[] {
  const out: CalendarDay[] = [];
  for (let t = utc(from).getTime(); t <= utc(to).getTime(); t += DAY) {
    const d = new Date(t);
    const date = d.toISOString().slice(0, 10);
    const list = events.filter((e) => e.date === date);
    const kind = RANK.find((k) => list.some((e) => e.kind === k)) ?? null;
    const net = list.reduce((s, e) => s + Math.round(signed(e) * 100), 0) / 100;
    const what = list.length
      ? list.map((e) => `${EVENT_WORDS[e.kind]} ${e.name} ${money(signed(e), { sign: true })}`).join(', ')
      : tr('bills.noPayment');
    out.push({
      date,
      n: d.getUTCDate(),
      week: d.getUTCDay() === 1 ? tr('bills.monday') : '',
      weekend: d.getUTCDay() === 0 || d.getUTCDay() === 6,
      events: list,
      kind,
      net,
      label: `${weekday(date)}: ${what}`,
    });
  }
  return out;
}

/**
 * Months the days run through, with how many days of each, for the headers above the calendar. A month with few days
 * has no room for its whole name: up to 4 days get the short one, a single day none.
 */
export function monthSpans(days: CalendarDay[]): { label: string; days: number }[] {
  const out: { key: string; days: number }[] = [];
  for (const d of days) {
    const key = d.date.slice(0, 7);
    const last = out[out.length - 1];
    if (last?.key === key) last.days++;
    else out.push({ key, days: 1 });
  }
  const name = (key: string, days: number) => (days > 4 ? longMonth(key) : days > 1 ? shortMonth(key)! : '');
  return out.map(({ key, days }) => ({ label: capital(name(key, days)), days }));
}

const KEYS: Record<string, (index: number, count: number) => number> = {
  ArrowRight: (i) => i + 1,
  ArrowLeft: (i) => i - 1,
  PageDown: (i) => i + 7,
  PageUp: (i) => i - 7,
  Home: () => 0,
  End: (_, count) => count - 1,
};

/** The day the keyboard moves to: arrows by a day, Page Up and Down by a week, Home and End to the ends. */
export function moveDay(index: number, key: string, count: number): number | null {
  const move = KEYS[key];
  return move ? Math.min(count - 1, Math.max(0, move(index, count))) : null;
}
