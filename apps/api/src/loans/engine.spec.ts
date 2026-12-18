import { describe, expect, it } from 'vitest';
import {
  addMonths,
  annuity,
  type Installment,
  type LoanEvent,
  type LoanTerms,
  schedule,
  simulate,
  status,
  totals,
} from './engine.js';

const loan = (o: Partial<LoanTerms> = {}): LoanTerms => ({
  amount: 300_000,
  firstDue: '2024-01-15',
  months: 360,
  rate: 7.2,
  kind: 'equal',
  ...o,
});
const grosze = (rows: Installment[], f: (r: Installment) => number) =>
  rows.reduce((s, r) => s + Math.round(f(r) * 100), 0);

/** Repaid capital adds up to the amount to the grosz and the last installment clears the balance. */
function expectRepaid(terms: LoanTerms, rows: Installment[]) {
  expect(grosze(rows, (r) => r.principal + r.overpayment)).toBe(Math.round(terms.amount * 100));
  expect(rows.at(-1)!.balance).toBe(0);
  expect(rows.slice(0, -1).every((r) => r.balance > 0)).toBe(true);
  for (const r of rows)
    expect(Math.round(r.payment * 100)).toBe(Math.round((r.principal + r.interest) * 100));
}

describe('addMonths', () => {
  it('keeps the day and clamps it to shorter months', () => {
    expect(addMonths('2024-01-31', 1)).toBe('2024-02-29');
    expect(addMonths('2024-01-31', 2)).toBe('2024-03-31');
    expect(addMonths('2024-11-15', 2)).toBe('2025-01-15');
    expect(addMonths('2024-03-15', -3)).toBe('2023-12-15');
  });
});

describe('schedule', () => {
  it('equal installments match the annuity formula', () => {
    const rows = schedule(loan());
    const i = 0.072 / 12;
    const expected = (300_000 * i) / (1 - (1 + i) ** -360);
    expect(rows).toHaveLength(360);
    expect(rows[0].payment).toBeCloseTo(expected, 2);
    expect(rows[0].payment).toBe(2036.36);
    expect(annuity(300_000, i, 360)).toBeCloseTo(2036.36, 2);
    expect(rows.slice(0, -1).every((r) => r.payment === rows[0].payment)).toBe(true);
    expect(Math.abs(rows.at(-1)!.payment - rows[0].payment)).toBeLessThan(10);
    expect(rows[0].interest).toBe(1800);
    expect(rows[0].principal).toBe(236.36);
    expectRepaid(loan(), rows);
  });

  it('decreasing installments repay the same capital each month', () => {
    const terms = loan({ kind: 'decreasing', amount: 120_000, months: 120, rate: 6 });
    const rows = schedule(terms);
    expect(rows).toHaveLength(120);
    expect(rows[0]).toMatchObject({ principal: 1000, interest: 600, payment: 1600 });
    expect(rows[1]).toMatchObject({ principal: 1000, interest: 595, payment: 1595 });
    expect(rows.at(-1)).toMatchObject({ principal: 1000, interest: 5, balance: 0 });
    expectRepaid(terms, rows);
  });

  it('works at 0%', () => {
    for (const kind of ['equal', 'decreasing'] as const) {
      const terms = loan({ amount: 1000, months: 3, rate: 0, kind });
      const rows = schedule(terms);
      expect(rows.map((r) => r.payment)).toEqual([333.33, 333.33, 333.34]);
      expect(totals(rows).interest).toBe(0);
      expectRepaid(terms, rows);
    }
  });

  it('adds up to the grosz for awkward amounts', () => {
    for (const terms of [
      loan({ amount: 397_823.17, months: 359, rate: 7.05 }),
      loan({ amount: 10_000.01, months: 7, rate: 13.37, kind: 'decreasing' }),
      loan({ amount: 0.03, months: 2, rate: 5 }),
      loan({ amount: 50_000, months: 1, rate: 9 }),
    ]) {
      expectRepaid(terms, schedule(terms));
    }
  });

  it('a rate change counts from the installment on or after its date', () => {
    const terms = loan({ amount: 100_000, months: 120, rate: 6 });
    const rows = schedule(terms, [{ type: 'rate', date: '2025-01-15', rate: 9 }]);
    expect(rows[11].rate).toBe(6);
    expect(rows[12].rate).toBe(9);
    expect(rows[12].payment).toBeGreaterThan(rows[11].payment);
    expect(rows).toHaveLength(120);
    const left = rows[11].balance;
    expect(rows[12].payment).toBeCloseTo(annuity(left, 0.09 / 12, 108), 2);
    expectRepaid(terms, rows);
  });

  it('an overpayment shortens the loan or lowers the installment', () => {
    const terms = loan({ amount: 100_000, months: 120, rate: 6 });
    const over = (effect: 'shorter' | 'lower'): LoanEvent => ({
      type: 'overpayment',
      date: '2024-06-20',
      amount: 20_000,
      effect,
    });
    const base = schedule(terms);
    const shorter = schedule(terms, [over('shorter')]);
    const lower = schedule(terms, [over('lower')]);

    expect(shorter[5].overpayment).toBe(20_000);
    expect(shorter[5].balance).toBeCloseTo(base[5].balance - 20_000, 2);
    expect(shorter.length).toBeLessThan(base.length);
    expect(shorter[6].payment).toBe(base[6].payment);

    expect(lower).toHaveLength(120);
    expect(lower[6].payment).toBeLessThan(base[6].payment);

    expect(totals(shorter).interest).toBeLessThan(totals(lower).interest);
    expect(totals(lower).interest).toBeLessThan(totals(base).interest);
    expectRepaid(terms, shorter);
    expectRepaid(terms, lower);
  });

  it('an overpayment larger than the balance ends the loan', () => {
    const terms = loan({ amount: 10_000, months: 12, rate: 5 });
    const rows = schedule(terms, [
      { type: 'overpayment', date: '2024-03-01', amount: 50_000, effect: 'shorter' },
    ]);
    expect(rows).toHaveLength(2);
    expect(rows[1].balance).toBe(0);
    expectRepaid(terms, rows);
  });

  it('decreasing installments get shorter after an overpayment', () => {
    const terms = loan({ kind: 'decreasing', amount: 12_000, months: 12, rate: 0 });
    const rows = schedule(terms, [
      { type: 'overpayment', date: '2024-01-20', amount: 3000, effect: 'shorter' },
    ]);
    expect(rows).toHaveLength(9);
    expectRepaid(terms, rows);
  });
});

describe('status', () => {
  it('splits what is paid and what is left on a given day', () => {
    const terms = loan({ amount: 12_000, months: 12, rate: 0 });
    const rows = schedule(terms);
    const s = status(terms, rows, '2024-03-20');
    expect(s).toMatchObject({
      balance: 9000,
      paidCount: 3,
      leftCount: 9,
      paidPrincipal: 3000,
      paidInterest: 0,
    });
    expect(s.current?.date).toBe('2024-03-15');
    expect(s.next?.date).toBe('2024-04-15');
    expect(s.last?.date).toBe('2024-12-15');
  });

  it('before the first installment nothing is paid', () => {
    const terms = loan({ firstDue: '2030-01-01' });
    const s = status(terms, schedule(terms), '2026-12-22');
    expect(s).toMatchObject({ balance: 300_000, paidCount: 0, leftCount: 360 });
    expect(s.current?.n).toBe(1);
  });
});

describe('simulate', () => {
  const terms = loan({ amount: 100_000, months: 120, rate: 6 });

  it('a one-off overpayment saves interest and ends earlier', () => {
    const r = simulate(terms, [], { amount: 10_000, monthly: false, effect: 'shorter', from: '2025-01-20' });
    expect(r.savedInterest).toBeGreaterThan(0);
    expect(r.fewerMonths).toBeGreaterThan(0);
    expect(r.after.payment).toBe(r.before.payment);
    expect(r.savedInterest).toBeCloseTo(r.before.interest - r.after.interest, 2);
  });

  it('monthly overpayments save more than one', () => {
    const once = simulate(terms, [], { amount: 500, monthly: false, effect: 'shorter', from: '2025-01-20' });
    const monthly = simulate(terms, [], {
      amount: 500,
      monthly: true,
      effect: 'shorter',
      from: '2025-01-20',
    });
    expect(monthly.savedInterest).toBeGreaterThan(once.savedInterest);
    expect(monthly.fewerMonths).toBeGreaterThan(once.fewerMonths);
  });

  it('a lower installment keeps the end date', () => {
    const r = simulate(terms, [], { amount: 10_000, monthly: false, effect: 'lower', from: '2025-01-20' });
    expect(r.fewerMonths).toBe(0);
    expect(r.after.payment!).toBeLessThan(r.before.payment!);
  });
});
