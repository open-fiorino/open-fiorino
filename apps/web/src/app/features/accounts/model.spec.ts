import { describe, expect, it } from 'vitest';
import type { BankAccount } from '../transactions/model';
import { detail, summary } from './model';

const account = (over: Partial<BankAccount>): BankAccount => ({
  id: 1,
  name: 'Codzienne',
  bank: 'Example Bank',
  number: '11112222333344445555',
  currency: 'PLN',
  cash: false,
  balance: 100,
  pln: 100,
  balanceDate: '2026-12-01',
  balanceSource: 'file',
  count: 3,
  income: 50,
  expenses: 20,
  transfers: 0,
  duplicates: 0,
  level: 'full',
  business: false,
  canChange: true,
  canUpload: true,
  ...over,
});

describe('summary', () => {
  it('sums the home in zloty and names what stays out', () => {
    const s = summary([
      account({ id: 1 }),
      account({ id: 2, name: 'Euro', currency: 'EUR', balance: 10, pln: 42.5, income: 1.25, expenses: null }),
      account({ id: 3, name: 'Rachunki', balance: null, pln: null, income: 5, expenses: 7 }),
      account({ id: 4, name: 'Firma', business: true, pln: 1000, income: 900, expenses: 800 }),
      account({ id: 5, name: 'Balance only', level: 'balance', pln: 10, income: null, expenses: null }),
    ]);
    expect(s).toEqual({
      total: 152.5,
      income: 56.25,
      expenses: 27,
      missing: ['Rachunki'],
      business: ['Firma'],
    });
  });

  it('is zero without accounts', () => {
    expect(summary([])).toEqual({ total: 0, income: 0, expenses: 0, missing: [], business: [] });
  });
});

describe('detail', () => {
  it('says the bank and the end of the number, cash, or nothing that repeats the name', () => {
    expect(detail(account({}), 'cash')).toBe('Example Bank …5555');
    expect(detail(account({ cash: true }), 'cash')).toBe('cash');
    expect(detail(account({ number: '' }), 'cash')).toBe('Example Bank');
    expect(detail(account({ number: '', name: 'Example Bank' }), 'cash')).toBe('');
    expect(detail(account({ cash: true, name: 'Cash' }), 'cash')).toBe('');
  });
});
