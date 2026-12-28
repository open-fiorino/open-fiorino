import { tr } from '../../core/i18n';
import type { CategoryLook } from './look';

export interface BankAccount {
  id: number;
  name: string;
  bank: string;
  number: string;
  currency: string;
  cash: boolean;
  balance: number | null;
  /** The balance in zloty at today's rate. */
  pln: number | null;
  balanceDate: string | null;
  balanceSource: 'file' | 'manual' | null;
  count: number | null;
  /** This month in zloty, without own transfers; null when only the balance is seen. */
  income: number | null;
  expenses: number | null;
  /** Own transfers of this month, in the currency of the account. */
  transfers: number | null;
  /** Possible duplicates of this month not decided yet, left out of its income and spending. */
  duplicates: number | null;
  level: 'full' | 'balance';
  business: boolean;
  /** An administrator changes accounts they see in full. */
  canChange: boolean;
  /** Files go to own and shared accounts. */
  canUpload: boolean;
}

export interface Category {
  id: number;
  name: string;
  /** The envelope it is in gives it its colour and icon; null when it is in none. */
  look: CategoryLook | null;
}

export interface Rule {
  id: number;
  pattern: string;
  categoryId: number;
  category: string;
}

export interface Transaction {
  id: number;
  date: string;
  amount: number;
  description: string;
  counterparty: string;
  source: 'file' | 'manual' | 'personal';
  transfer: boolean;
  /** The own account on the other side of a transfer; null for one outside the app or one hidden from the person. */
  transferAccountId: number | null;
  transferAccount: string | null;
  categoryId: number | null;
  category: string | null;
  look: CategoryLook | null;
  /** Where the category comes from: a hand, a rule of the home, an earlier choice for the shop, the list of companies or the bank. */
  categoryBy: 'rule' | 'user' | 'learned' | 'company' | 'bank' | null;
  accountId: number;
  account: string;
  currency: string;
  /** The amount in zloty at the NBP rate of its day; null when that rate is not known. */
  pln: number | null;
  /** Suggested words for an "always like this" rule. */
  pattern: string;
  note: string;
  tags: string[];
  /** Parts in their own categories; empty when the transaction is whole. */
  splits: { categoryId: number; category: string; amount: number; look: CategoryLook | null }[];
  /** An earlier one of the same day and amount from another statement, until someone decides. */
  duplicate: { id: number; description: string; file: string | null; source: 'file' | 'manual' } | null;
  /** The month's sum of purchases another person hid from you, dated the 1st; it cannot be changed. */
  personal: boolean;
  /** Who the purchase is hidden from; null when everyone who sees the account sees it. */
  privacy: Privacy | null;
  /** The member may change it: a whole transaction on an account they may change. */
  canChange: boolean;
  /** The member may hide it from others: an expense on their own or a shared account. */
  canHide: boolean;
  /** The balance of its account right after it, in a list of one account in the order of days; else null. */
  after: number | null;
}

export interface Privacy {
  by: string;
  byId: number;
  /** The day it shows again; null until shown by hand. */
  until: string | null;
  from: { id: number; name: string }[];
}

/** "Wydatki osobiste" of a month: what each other person hid from you, also at zero. */
export interface Personal {
  month: string;
  people: { userId: number; name: string; amount: number }[];
}

/** "Ukryta przed Jan do 26 gru": for a pill on the list. */
export function hiddenLabel(p: Privacy, day: (iso: string) => string): string {
  const names = p.from.map((f) => f.name).join(', ');
  return tr('transactions.hiddenFrom', {
    names,
    more: p.until ? tr('transactions.untilDate', { until: day(p.until) }) : '',
  });
}

export interface Proposal {
  id: number;
  date: string;
  amount: number;
  description: string;
  counterparty: string;
  account: string;
  currency: string;
  pln: number | null;
  categoryId: number | null;
  category: string | null;
}

export interface Proposals {
  count: number;
  amount: number;
  items: Proposal[];
}

export interface Totals {
  expenses: number;
  income: number;
  count: number;
  transfers: number;
  /** Transactions in another currency than zloty. */
  foreign: number;
  /** Spending and income without a known NBP rate, left out of the sums. */
  noRate: number;
  /** Possible duplicates not decided yet, left out of the sums. */
  duplicates: number;
  /** All amounts with own transfers and possible duplicates, as the balance counts them, in the currency of the one account listed. */
  net: number;
}

export const KINDS = [
  { value: 'expense', label: tr('transactions.expenses') },
  { value: 'income', label: tr('common.income') },
  { value: 'transfer', label: tr('transactions.ownTransfers') },
];
