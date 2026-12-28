import { addDays, sumOf } from '../../ui';
import type { BankAccount } from '../transactions/model';

/** What the top of "Konta" says: the home's money now and this month, and which accounts stay out of it. */
export interface Summary {
  /** Balances in zloty of the accounts of the home with a known balance and rate. */
  total: number;
  income: number;
  expenses: number;
  /** Accounts of the home without a balance, or in a currency without a rate. */
  missing: string[];
  /** Accounts of a business: their books are separate. */
  business: string[];
}

export function summary(accounts: readonly BankAccount[]): Summary {
  const home = accounts.filter((a) => !a.business);
  return {
    total: sumOf(home, (a) => a.pln),
    income: sumOf(home, (a) => a.income),
    expenses: sumOf(home, (a) => a.expenses),
    missing: home.filter((a) => a.pln === null).map((a) => a.name),
    business: accounts.filter((a) => a.business).map((a) => a.name),
  };
}

/** `mBank …0001`, `gotówka`, or nothing when the name already says it. */
export function detail(a: BankAccount, cash: string): string {
  const text = a.cash ? cash : a.number ? `${a.bank} …${a.number.slice(-4)}` : a.bank;
  return text.toLowerCase() === a.name.toLowerCase() ? '' : text;
}

/** A day with the sum of the transactions of an account on it. */
export interface DayTotal {
  date: string;
  amount: number;
}

/** What a balance typed for the end of a day means for the whole history of an account. */
export interface Start {
  /** The day before the first transaction: the earliest a balance may be given for; null without transactions. */
  from: string | null;
  /** The balance before the first transaction. */
  start: number;
  /** Today's balance: the typed one with every later transaction. */
  now: number;
}

const cents = (x: number) => Math.round(x * 100);

/** Counts the start and today from `balance` at the end of `day`; null when the day is outside the history. */
export function startFrom(
  balance: number,
  day: string,
  days: readonly DayTotal[],
  today: string,
): Start | null {
  const from = days.length ? addDays(days[0]!.date, -1) : null;
  if (day > today || (from !== null && day < from)) return null;
  let start = cents(balance);
  let now = cents(balance);
  for (const d of days) {
    if (d.date <= day) start -= cents(d.amount);
    else now += cents(d.amount);
  }
  return { from, start: start / 100, now: now / 100 };
}
