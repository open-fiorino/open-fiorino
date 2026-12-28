import { describe, expect, it } from 'vitest';
import type { BankAccount } from '../transactions/model';
import { type DayTotal, detail, startFrom, summary } from './model';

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

describe('startFrom', () => {
  const TODAY = '2026-12-28';
  const days: DayTotal[] = [
    { date: '2026-12-01', amount: 5000 },
    { date: '2026-12-10', amount: -900.5 },
    { date: '2026-12-20', amount: -100 },
  ];

  it('takes a balance of the day before the first transaction as the start', () => {
    expect(startFrom(1000, '2026-11-30', days, TODAY)).toEqual({
      from: '2026-11-30',
      start: 1000,
      now: 4999.5,
    });
  });

  it('counts back from a day in the middle', () => {
    expect(startFrom(4500, '2026-12-15', days, TODAY)).toEqual({
      from: '2026-11-30',
      start: 400.5,
      now: 4400,
    });
  });

  it('counts back from today', () => {
    expect(startFrom(4000, TODAY, days, TODAY)).toEqual({ from: '2026-11-30', start: 0.5, now: 4000 });
  });

  it('counts the transactions of the chosen day as done by its end', () => {
    expect(startFrom(4099.5, '2026-12-10', days, TODAY)?.start).toBe(0);
    expect(startFrom(4099.5, '2026-12-10', days, TODAY)?.now).toBe(3999.5);
  });

  it('moves the start back and keeps today when an older file adds earlier days', () => {
    const before = startFrom(4000, TODAY, days, TODAY)!;
    const older = [{ date: '2026-11-05', amount: -200 }, { date: '2026-11-20', amount: 300 }, ...days];
    const after = startFrom(4000, TODAY, older, TODAY)!;
    expect(after).toEqual({ from: '2026-11-04', start: -99.5, now: before.now });
  });

  it('takes a negative balance', () => {
    expect(startFrom(-50.25, TODAY, days, TODAY)?.start).toBe(-4049.75);
  });

  it('refuses a day before the history or after today', () => {
    expect(startFrom(1, '2026-11-29', days, TODAY)).toBeNull();
    expect(startFrom(1, '2026-12-29', days, TODAY)).toBeNull();
  });

  it('without transactions takes any day up to today', () => {
    expect(startFrom(10, '2020-01-01', [], TODAY)).toEqual({ from: null, start: 10, now: 10 });
  });
});
