/** Which bank transaction paid which installment. Pure: no database, no clock. */
import { addDays, daysBetween } from '../common/dates.js';
import { round2 } from '../common/money.js';
import type { Installment } from './engine.js';
import type { BankInstallment } from './history.js';

/** Share of the installment a debit may differ by and still be it. */
export const AMOUNT_TOLERANCE = 0.02;
/** Days a debit may come before or after the day of collection. */
const DAY_TOLERANCE = 5;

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
  /** Debits that could be it when none was taken for sure; a person picks one. */
  maybe?: number[];
}

export type PaymentState = 'paid' | 'waiting' | 'late';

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
    Math.abs(daysBetween(due, d.date)) <= DAY_TOLERANCE
  );
}

/** Days a debit may be booked apart from the installment in the bank's own list of the loan. */
const SAME_DAY = 1;

/** The installment as it really went, when the bank's list has one within ten days of the counted day. */
export function real(row: Installment, history: BankInstallment[]): BankInstallment | null {
  const off = (h: BankInstallment) => Math.abs(daysBetween(row.date, h.date));
  return history.filter((h) => off(h) <= 10).sort((a, b) => off(a) - off(b))[0] ?? null;
}

/**
 * Each installment with the debit that paid it. A person's pin wins. An installment known from the bank's list
 * takes the one debit of the same amount and day; with none or several a person decides. The rest is the closest
 * fitting debit by day, then by amount, each debit used once.
 */
export function match(
  counted: Installment[],
  dueDay: number | null,
  debits: Debit[],
  pins: Pin[],
  history: BankInstallment[] = [],
): Paid[] {
  const pinned = new Map(pins.map((p) => [p.month, p.txId]));
  const used = new Set(pins.flatMap((p) => (p.txId === null ? [] : [p.txId])));
  // A person has thousands of debits and each installment looks at a few days of them.
  const byDay = Map.groupBy(debits, (d) => d.date);
  return counted.map((own) => {
    const bank = real(own, history);
    const row = withBank(own, bank);
    const due = dueDate(own.date, dueDay);
    const month = monthOf(due);
    if (pinned.has(month)) return { row, due, txId: pinned.get(month)!, pinned: true };
    if (bank) {
      const free = debits.filter((d) => !used.has(d.id));
      const exact = free.filter(
        (d) => d.amount === -bank.payment && Math.abs(daysBetween(bank.date, d.date)) <= SAME_DAY,
      );
      const txId = exact.length === 1 ? exact[0]!.id : null;
      if (txId !== null) used.add(txId);
      const maybe = exact.length ? exact : free.filter((d) => fits(d, bank.payment, bank.date));
      return { row, due, txId, pinned: false, ...(txId === null ? { maybe: maybe.map((d) => d.id) } : {}) };
    }
    const best = Array.from({ length: 2 * DAY_TOLERANCE + 1 }, (_, i) => addDays(due, i - DAY_TOLERANCE))
      .flatMap((day) => byDay.get(day) ?? [])
      .filter((d) => !used.has(d.id) && fits(d, row.payment, due))
      .sort(
        (a, b) =>
          Math.abs(daysBetween(due, a.date)) - Math.abs(daysBetween(due, b.date)) ||
          Math.abs(-a.amount - row.payment) - Math.abs(-b.amount - row.payment) ||
          a.id - b.id,
      )[0];
    if (best) used.add(best.id);
    return { row, due, txId: best?.id ?? null, pinned: false };
  });
}

/** The counted installment with the numbers of the bank, when it has them. */
export function withBank(own: Installment, bank: BankInstallment | null): Installment {
  if (!bank) return own;
  const principal = bank.principal ?? Math.min(own.principal, bank.payment);
  return {
    ...own,
    date: bank.date,
    payment: bank.payment,
    principal,
    interest: round2(bank.payment - principal),
    balance: bank.balance,
  };
}

/** Paid once a debit is found; late when none came within 5 days after the day of collection. */
export function stateOf(p: Paid, today: string): PaymentState {
  if (p.txId !== null) return 'paid';
  return daysBetween(p.due, today) > DAY_TOLERANCE ? 'late' : 'waiting';
}

/** The installment collected in the month of `today`, if the loan has one then. */
export const thisMonth = (paid: Paid[], today: string) =>
  paid.find((p) => p.due.slice(0, 7) === today.slice(0, 7)) ?? null;
