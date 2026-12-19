import { describe, expect, it } from 'vitest';
import { addDays } from '../common/dates.js';
import {
  addMonths,
  annex,
  annuity,
  overpaymentEffect,
  overpaymentFee,
  plannedRates,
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

describe('overpaymentEffect', () => {
  const terms = loan({ amount: 100_000, months: 120, rate: 6 });
  const first: LoanEvent = { type: 'overpayment', date: '2025-01-20', amount: 10_000, effect: 'shorter' };
  const second: LoanEvent = { type: 'overpayment', date: '2026-03-20', amount: 5_000, effect: 'lower' };
  const rate: LoanEvent = { type: 'rate', date: '2025-06-01', rate: 7.5 };
  const events = [first, rate, second];

  it('equals the schedule with every event against the one without this overpayment', () => {
    for (const e of [first, second]) {
      const withIt = schedule(terms, events);
      const without = schedule(
        terms,
        events.filter((x) => x !== e),
      );
      const next = (rows: Installment[]) => rows.find((r) => r.date > e.date)!.payment;
      expect(overpaymentEffect(terms, events, e)).toEqual({
        savedInterest: Math.round((totals(without).interest - totals(withIt).interest) * 100) / 100,
        fewerMonths: without.length - withIt.length,
        lowerPayment: Math.round((next(without) - next(withIt)) * 100) / 100,
      });
    }
  });

  it('a shorter period ends earlier, a lower installment keeps the end', () => {
    const shorter = overpaymentEffect(terms, events, first);
    expect(shorter.fewerMonths).toBeGreaterThan(0);
    expect(shorter.lowerPayment).toBe(0);
    expect(shorter.savedInterest).toBeGreaterThan(0);
    const lower = overpaymentEffect(terms, events, second);
    expect(lower.fewerMonths).toBe(0);
    expect(lower.lowerPayment).toBeGreaterThan(0);
    expect(lower.savedInterest).toBeGreaterThan(0);
  });
});

describe('grace period', () => {
  it('charges only interest, then repays the loan in the installments left', () => {
    const terms = loan({ amount: 120_000, months: 120, rate: 6, grace: 12 });
    const rows = schedule(terms);
    expect(rows).toHaveLength(120);
    for (const r of rows.slice(0, 12)) expect(r).toMatchObject({ principal: 0, interest: 600, payment: 600 });
    expect(rows[11].balance).toBe(120_000);
    expect(rows[12].payment).toBeCloseTo(annuity(120_000, 0.005, 108), 2);
    expectRepaid(terms, rows);
  });

  it('decreasing installments split the capital over the months after it', () => {
    const terms = loan({ kind: 'decreasing', amount: 12_000, months: 15, rate: 0, grace: 3 });
    const rows = schedule(terms);
    expect(rows.slice(0, 3).every((r) => r.payment === 0)).toBe(true);
    expect(rows[3].principal).toBe(1000);
    expectRepaid(terms, rows);
  });

  it('a loan saved before grace existed gives the same schedule', () => {
    expect(schedule(loan({ grace: 0 }))).toEqual(schedule(loan()));
  });
});

describe('fixed rate, then index plus margin', () => {
  const terms = loan({ amount: 100_000, months: 120, rate: 7 });
  const plan = { fixedUntil: '2025-06-30', forecast: 5.5 };

  it('switches to the forecast after the fixed period', () => {
    const rows = schedule(terms, plannedRates(plan, '2024-03-01'));
    expect(rows.find((r) => r.date === '2025-06-15')!.rate).toBe(7);
    const switched = rows.find((r) => r.date === '2025-07-15')!;
    expect(switched.rate).toBe(5.5);
    expect(switched.payment).toBeLessThan(rows[0].payment);
    expectRepaid(terms, rows);
  });

  it('a recorded rate counts until today, the forecast after it', () => {
    const events: LoanEvent[] = [
      ...plannedRates(plan, '2026-03-01'),
      { type: 'rate', date: '2026-01-15', rate: 6.4 },
    ];
    const rows = schedule(terms, events);
    expect(rows.find((r) => r.date === '2025-12-15')!.rate).toBe(5.5);
    expect(rows.find((r) => r.date === '2026-02-15')!.rate).toBe(6.4);
    expect(rows.find((r) => r.date === '2026-03-15')!.rate).toBe(5.5);
  });

  it('a rate recorded for the same day as the switch wins', () => {
    const events: LoanEvent[] = [
      ...plannedRates(plan, '2024-03-01'),
      { type: 'rate', date: '2025-07-01', rate: 8 },
    ];
    expect(schedule(terms, events).find((r) => r.date === '2025-07-15')!.rate).toBe(8);
  });

  it('a variable rate uses the forecast from tomorrow', () => {
    expect(plannedRates({ fixedUntil: null, forecast: 6 }, '2026-12-22')).toEqual([
      { type: 'rate', date: '2026-12-23', rate: 6 },
    ]);
    expect(plannedRates(null, '2026-12-22')).toEqual([]);
    expect(addDays('2024-12-31', 1)).toBe('2025-01-01');
  });
});

describe('balance from the bank', () => {
  it('replaces the computed balance and keeps the number of installments', () => {
    const terms = loan({ amount: 100_000, months: 120, rate: 6 });
    const rows = schedule(terms, [{ type: 'balance', date: '2024-06-20', amount: 95_000 }]);
    expect(rows[5].balance).toBe(95_000);
    expect(rows).toHaveLength(120);
    expect(rows[6].payment).toBeCloseTo(annuity(95_000, 0.005, 114), 2);
    expect(rows.at(-1)!.balance).toBe(0);
  });
});

describe('overpayment fee', () => {
  const fee = { percent: 1, until: '2025-06-30' };

  it('takes a percent of the amount until the chosen day', () => {
    expect(overpaymentFee(fee, '2025-06-30', 10_000)).toBe(100);
    expect(overpaymentFee(fee, '2025-07-01', 10_000)).toBe(0);
    expect(overpaymentFee({ percent: 2, until: null }, '2040-01-01', 1234.56)).toBe(24.69);
    expect(overpaymentFee(null, '2025-01-01', 10_000)).toBe(0);
  });

  it('the calculator subtracts it from the interest saved', () => {
    const terms = loan({ amount: 100_000, months: 120, rate: 6 });
    const ask = { amount: 10_000, monthly: false, effect: 'shorter' as const };
    const now = simulate(terms, [], { ...ask, from: '2025-01-20' }, fee);
    expect(now.fee).toBe(100);
    expect(now.net).toBeCloseTo(now.savedInterest - 100, 2);
    const later = simulate(terms, [], { ...ask, from: '2025-07-20' }, fee);
    expect(later.fee).toBe(0);
    expect(later.net).toBe(later.savedInterest);
  });

  it('monthly overpayments pay it for each one within the period', () => {
    const terms = loan({ amount: 100_000, months: 120, rate: 6 });
    const r = simulate(terms, [], { amount: 500, monthly: true, effect: 'shorter', from: '2025-01-20' }, fee);
    expect(r.fee).toBe(25);
  });
});

describe('annex', () => {
  const terms = loan({ amount: 300_000, months: 300, rate: 7.05 });
  const sign = (rate: number, cost: number, months = 60) =>
    annex(terms, [], { rate, cost, months, from: '2026-12-22' })!;

  it('a lower rate lowers the installment and pays back its cost', () => {
    const r = sign(5.9, 1000);
    expect(r.newPayment).toBeLessThan(r.payment);
    expect(r.monthly).toBeCloseTo(r.payment - r.newPayment, 2);
    expect(r.payback).toBe(Math.ceil(1000 / r.monthly));
    expect(r.periodGain).toBeGreaterThan(0);
    expect(r.wholeGain).toBeGreaterThan(r.periodGain);
    expect(r.verdict).toBe('pays');
  });

  it('a higher rate never pays', () => {
    const r = sign(7.5, 500);
    expect(r.payback).toBeNull();
    expect(r.periodGain).toBeLessThan(0);
    expect(r.wholeGain).toBeLessThan(0);
    expect(r.verdict).toBe('no');
  });

  it('a small difference does not cover a large cost within the annex', () => {
    const r = sign(7, 20_000, 12);
    expect(r.payback).toBeGreaterThan(12);
    expect(r.periodGain).toBeLessThan(0);
    expect(r.verdict).toBe('no');
  });

  it('the same rate at no cost changes nothing', () => {
    const r = sign(7.05, 0);
    expect(r).toMatchObject({ monthly: 0, periodGain: 0, wholeGain: 0, payback: null });
  });

  it('keeps the rate changes after the annex', () => {
    const events = plannedRates({ fixedUntil: '2027-06-30', forecast: 6 }, '2026-12-22');
    const r = annex(terms, events, { rate: 5, cost: 0, months: 3, from: '2026-12-22' })!;
    const base = schedule(terms, events);
    expect(r.wholeGain).toBeGreaterThan(0);
    expect(r.end).toBe(base.at(-1)!.date);
  });

  it('a paid-off loan has nothing to change', () => {
    expect(annex(loan({ months: 2 }), [], { rate: 1, cost: 0, months: 12, from: '2030-01-01' })).toBeNull();
  });
});
