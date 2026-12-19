/** Which bank transaction paid which installment. Pure: no database, no clock. */
import type { Installment } from './engine.js';

/** Share of the installment a debit may differ by and still be it. */
export const AMOUNT_TOLERANCE = 0.02;
/** Days a debit may come before or after the day of collection. */
export const DAY_TOLERANCE = 5;

export interface Debit {
  id: number;
  date: string;
  /** Negative for money out, in the account currency. */
  amount: number;
}

/** A person's decision for the installment of one month: this transaction, or none (`txId` null). */
export interface Pin {
  month: string;
  txId: number | null;
}

export interface Paid {
  /** The installment as the schedule has it. */
  row: Installment;
  /** Day the bank collects it: the day of collection in the installment's month. */
  due: string;
  txId: number | null;
  /** Set by a person rather than recognised. */
  pinned: boolean;
}

export type PaymentState = 'paid' | 'waiting' | 'late';

const DAY = 86_400_000;
const days = (a: string, b: string) => Math.round((Date.parse(a) - Date.parse(b)) / DAY);

/** `YYYY-MM-01` of a day. */
export const monthOf = (iso: string) => `${iso.slice(0, 7)}-01`;

/** The day of collection in the month of `iso`; the 31st becomes the last day of a shorter month. */
export function dueDate(iso: string, dueDay: number | null): string {
  if (!dueDay) return iso;
  const [y, m] = iso.split('-').map(Number);
  const last = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return `${iso.slice(0, 8)}${String(Math.min(dueDay, last)).padStart(2, '0')}`;
}

/** Whether a debit looks like an installment due on `due`: amount within 2%, day within 5 days. */
export function fits(d: Debit, payment: number, due: string): boolean {
  if (d.amount >= 0 || payment <= 0) return false;
  return (
    Math.abs(-d.amount - payment) <= payment * AMOUNT_TOLERANCE + 1e-9 &&
    Math.abs(days(d.date, due)) <= DAY_TOLERANCE
  );
}

/**
 * Each installment with the debit that paid it. A person's pin wins; the rest is the closest fitting
 * debit by day, then by amount, each debit used once.
 */
export function match(rows: Installment[], dueDay: number | null, debits: Debit[], pins: Pin[]): Paid[] {
  const pinned = new Map(pins.map((p) => [p.month, p.txId]));
  const used = new Set(pins.flatMap((p) => (p.txId === null ? [] : [p.txId])));
  return rows.map((row) => {
    const due = dueDate(row.date, dueDay);
    const month = monthOf(due);
    if (pinned.has(month)) return { row, due, txId: pinned.get(month)!, pinned: true };
    const best = debits
      .filter((d) => !used.has(d.id) && fits(d, row.payment, due))
      .sort(
        (a, b) =>
          Math.abs(days(a.date, due)) - Math.abs(days(b.date, due)) ||
          Math.abs(-a.amount - row.payment) - Math.abs(-b.amount - row.payment) ||
          a.id - b.id,
      )[0];
    if (best) used.add(best.id);
    return { row, due, txId: best?.id ?? null, pinned: false };
  });
}

/** Paid once a debit is found; late when none came within 5 days after the day of collection. */
export function stateOf(p: Paid, today: string): PaymentState {
  if (p.txId !== null) return 'paid';
  return days(today, p.due) > DAY_TOLERANCE ? 'late' : 'waiting';
}

/** The installment collected in the month of `today`, if the loan has one then. */
export const thisMonth = (paid: Paid[], today: string) =>
  paid.find((p) => p.due.slice(0, 7) === today.slice(0, 7)) ?? null;
