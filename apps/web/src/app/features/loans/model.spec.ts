import { describe, expect, it } from 'vitest';
import { byYear, firstPayment, type Installment, span } from './model';

const row = (
  date: string,
  principal: number,
  interest: number,
  balance: number,
  overpayment = 0,
): Installment => ({
  n: 0,
  date,
  rate: 5,
  payment: principal + interest,
  interest,
  principal,
  overpayment,
  balance,
});

const words = (n: number) => span(n).replace(/\u00a0/g, ' ');

describe('loan model', () => {
  it('groups installments by year', () => {
    const years = byYear([
      row('2024-11-15', 100.1, 10.2, 900),
      row('2024-12-15', 100.2, 9.1, 700, 100),
      row('2025-01-15', 100.3, 8.0, 599.7),
    ]);
    expect(
      years.map((y) => [y.year, y.principal, y.interest, y.overpayment, y.balance, y.months.length]),
    ).toEqual([
      ['2024', 200.3, 19.3, 100, 700, 2],
      ['2025', 100.3, 8, 0, 599.7, 1],
    ]);
  });

  it('previews the first installment', () => {
    expect(firstPayment(300_000, 360, 7.2, 'equal')).toBe(2036.36);
    expect(firstPayment(120_000, 120, 6, 'decreasing')).toBe(1600);
    expect(firstPayment(1200, 12, 0, 'equal')).toBe(100);
  });

  it('says how long', () => {
    expect(words(360)).toBe('30 lat');
    expect(words(14)).toBe('1 rok i 2 miesiące');
    expect(words(5)).toBe('5 miesięcy');
    expect(words(26)).toBe('2 lata i 2 miesiące');
  });
});
