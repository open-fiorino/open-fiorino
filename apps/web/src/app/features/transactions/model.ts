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
  /** Suggested words for an "always like this" rule. */
  pattern: string;
}

export interface Totals {
  expenses: number;
  income: number;
  count: number;
  transfers: number;
}

export const KINDS = [
  { value: 'expense', label: 'Wydatki' },
  { value: 'income', label: 'Wpływy' },
  { value: 'transfer', label: 'Przelewy własne' },
];

export const today = () => new Date().toLocaleDateString('sv-SE');
