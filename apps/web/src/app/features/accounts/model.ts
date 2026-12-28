import { sumOf } from '../../ui';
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
