import { describe, expect, it } from 'vitest';
import {
  byYear,
  type Installment,
  type Loan,
  type Payment,
  payerText,
  paymentText,
  rateGap,
  rateText,
  span,
} from './model';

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

  it('says how long', () => {
    expect(words(360)).toBe('30 lat');
    expect(words(14)).toBe('1 rok i 2 miesiące');
    expect(words(5)).toBe('5 miesięcy');
    expect(words(26)).toBe('2 lata i 2 miesiące');
  });
});

describe('rate', () => {
  const loan = (o: Partial<Loan>): Loan => ({
    id: 1,
    name: 'Dom',
    bank: '',
    amount: 1000,
    firstDue: '2024-01-15',
    months: 12,
    rate: 7.05,
    kind: 'equal',
    rateType: 'fixed',
    fixedUntil: null,
    indexName: '',
    indexRate: null,
    margin: null,
    grace: 0,
    feePercent: null,
    feeUntil: null,
    homeValue: null,
    payer: null,
    accountId: null,
    dueDay: null,
    envelopeId: null,
    payerName: null,
    accountName: null,
    envelopeName: null,
    ...o,
  });

  it('describes a fixed, periodic and variable rate', () => {
    expect(rateText(loan({}))).toBe('Stałe 7,05%');
    expect(
      rateText(loan({ rateType: 'periodic', fixedUntil: '2028-06-30', indexName: 'WIBOR 6M', margin: 2.1 })),
    ).toMatch(/^Stałe 7,05% do 30 czerwca 2028, potem WIBOR 6M plus marża 2,1%$/);
    expect(rateText(loan({ rateType: 'variable', margin: 2 }))).toBe('Zmienne: wskaźnik plus marża 2%');
  });

  it('compares the loan with another rate in percentage points', () => {
    expect(rateGap(7.05, 5.9)).toBe(1.15);
    expect(rateGap(4, 6.5)).toBe(-2.5);
  });
});

describe('payment', () => {
  const p: Payment = {
    n: 3,
    due: '2026-12-15',
    payment: 2650,
    principal: 574.26,
    interest: 2075.74,
    state: 'waiting',
    pinned: false,
    tx: null,
  };
  it('says the state of this month’s installment', () => {
    expect(paymentText(p)).toBe('Rata za grudzień, termin 15 grudnia 2026');
    expect(paymentText({ ...p, state: 'late' })).toBe(
      'Rata za grudzień, termin 15 grudnia 2026; do 20 grudnia 2026 jej nie było na wyciągu',
    );
    expect(
      paymentText({
        ...p,
        state: 'paid',
        tx: { id: 1, date: '2026-12-14', amount: -2650, account: 'Konto' },
      }),
    ).toBe('Rata za grudzień, pobrana 14 grudnia 2026');
  });
  it('names who repays', () => {
    expect(payerText({ payer: 'joint', payerName: null })).toBe('Wspólnie');
    expect(payerText({ payer: 2, payerName: 'Ola' })).toBe('Ola');
    expect(payerText({ payer: null, payerName: null })).toBe('');
  });
});
