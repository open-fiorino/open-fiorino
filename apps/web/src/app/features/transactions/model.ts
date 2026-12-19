export interface BankAccount {
  id: number;
  name: string;
  bank: string;
  number: string;
  currency: string;
  cash: boolean;
  balance: number | null;
  balanceDate: string | null;
  balanceSource: 'file' | 'manual' | null;
  count: number;
  business: boolean;
}

export interface Category {
  id: number;
  name: string;
}

export interface Rule {
  id: number;
  pattern: string;
  category: string;
}

export interface Transaction {
  id: number;
  date: string;
  amount: number;
  description: string;
  counterparty: string;
  source: 'file' | 'manual';
  transfer: boolean;
  categoryId: number | null;
  category: string | null;
  categoryBy: 'rule' | 'user' | null;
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
  splits: { categoryId: number; category: string; amount: number }[];
  /** An earlier one of the same day and amount from another statement, until someone decides. */
  duplicate: { id: number; description: string; file: string | null; source: 'file' | 'manual' } | null;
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
}

export const KINDS = [
  { value: 'expense', label: 'Wydatki' },
  { value: 'income', label: 'Wpływy' },
  { value: 'transfer', label: 'Przelewy własne' },
];

export const today = () => new Date().toLocaleDateString('sv-SE');
