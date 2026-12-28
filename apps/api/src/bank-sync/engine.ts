import type { Statement, StatementRow } from '../bank/parsers/index.js';
import { round2 } from '../common/money.js';
import { addDays } from '../common/dates.js';
import { numberOf } from './enable-banking.js';
import type { Fault, SourceBalance, SourceTransaction } from './source.js';

/** Days fetched again each time: a bank books card payments a few days late. */
export const OVERLAP_DAYS = 10;

/** The first day to ask for; null for the whole history. */
export const fetchFrom = (fetchedOn: string | null): string | null =>
  fetchedOn && addDays(fetchedOn, -OVERLAP_DAYS);

const text = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();
const isDay = (d: string | null | undefined): d is string => !!d && /^\d{4}-\d\d-\d\d$/.test(d);
/** The provider writes amounts with a dot; anything else is not guessed. */
const amountOf = (raw: string | null | undefined) =>
  /^[+-]?\d+(\.\d+)?$/.test(raw ?? '') ? round2(Number(raw)) : null;

/**
 * A booked transaction as a row of a statement; null for one that is not booked yet, has no day or amount, or is in
 * another currency than its account.
 */
export function rowOf(t: SourceTransaction, currency: string): StatementRow | null {
  if (t.status !== 'BOOK') return null;
  // Files of banks are read by the day of the operation too.
  const days = [t.transaction_date, t.booking_date, t.value_date].filter(isDay);
  const size = amountOf(t.transaction_amount?.amount);
  const out = t.credit_debit_indicator === 'DBIT';
  if (!days.length || !size || !(out || t.credit_debit_indicator === 'CRDT')) return null;
  if ((t.transaction_amount?.currency ?? currency) !== currency) return null;
  const [party, account] = out ? [t.creditor, t.creditor_account] : [t.debtor, t.debtor_account];
  const title = text((t.remittance_information ?? []).join(' '));
  const booked = isDay(t.booking_date) && t.booking_date !== days[0] ? t.booking_date : null;
  return {
    date: days[0]!,
    booked,
    amount: out ? -Math.abs(size) : Math.abs(size),
    description:
      title || text(t.note) || (text(party?.name) ? '' : text(t.bank_transaction_code?.description)),
    counterparty: text(party?.name),
    counterAccount: numberOf(account),
    balance: null,
    ref: text(t.entry_reference) || null,
  };
}

/** Kinds of a balance from the best: what is booked, then what may be spent, which counts blockades and credit too. */
const BALANCES = ['ITBD', 'CLBD', 'XPCD', 'ITAV', 'CLAV', 'PRCD', 'VALU', 'OTHR'];

/** The balance to show, as of a day not later than `today`; null when the bank gives none that fits. */
export function balanceOf(
  balances: SourceBalance[],
  currency: string,
  today: string,
): Statement['closingBalance'] {
  for (const kind of BALANCES) {
    for (const b of balances) {
      const amount = amountOf(b.balance_amount?.amount);
      if (b.balance_type !== kind || amount === null) continue;
      if ((b.balance_amount?.currency ?? currency) !== currency) continue;
      // Without a day of its own the balance is of now, and the previous closing one of yesterday.
      const usual = kind === 'PRCD' ? addDays(today, -1) : today;
      const day = isDay(b.reference_date) ? b.reference_date : usual;
      return { amount, date: day < today ? day : today };
    }
  }
  return null;
}

/** What the bank gave for one account, in the form files are read into. */
export function statementOf(
  account: { bank: string; number: string; currency: string },
  transactions: SourceTransaction[],
  balances: SourceBalance[],
  today: string,
): Statement {
  return {
    bank: 'bank',
    bankName: account.bank,
    format: 'bank',
    account: account.number || null,
    label: '',
    currency: account.currency,
    rows: transactions
      .flatMap((t) => rowOf(t, account.currency) ?? [])
      .sort((a, b) => a.date.localeCompare(b.date)),
    closingBalance: balanceOf(balances, account.currency, today),
    warnings: [],
  };
}

const HOUR_MS = 3_600_000;
export const DAY_HOURS = 24;
/** Hours to the next try after each failure in a row; many banks let the app in only four times a day by itself. */
const GAPS = [1, 3, 8, DAY_HOURS];
/** What the provider advises once the bank says that it was asked too often. */
const LIMIT_HOURS = 6;

export interface Plan {
  /** Null: nothing helps but the person. */
  nextAt: Date | null;
  failures: number;
  failingSince: Date | null;
}

/** When to fetch again after a fetch that ended with `fault`, or well (null). */
export function planNext(now: Date, fault: Fault | null, before: Omit<Plan, 'nextAt'>): Plan {
  const after = (hours: number) => new Date(now.getTime() + hours * HOUR_MS);
  if (!fault) return { nextAt: after(DAY_HOURS), failures: 0, failingSince: null };
  const failed = { failures: before.failures + 1, failingSince: before.failingSince ?? now };
  if (fault === 'expired') return { nextAt: null, ...failed };
  // Asking sooner changes nothing until somebody mends the key or gives the access back.
  if (fault === 'key' || fault === 'noAccess') return { nextAt: after(DAY_HOURS), ...failed };
  const gap = GAPS[Math.min(before.failures, GAPS.length - 1)]!;
  return { nextAt: after(fault === 'limit' ? Math.max(gap, LIMIT_HOURS) : gap), ...failed };
}
