import { describe, expect, it } from 'vitest';
import { addDays } from '../common/dates.js';
import {
  annex,
  annuity,
  overpaymentEffect,
  overpaymentFee,
  owedOn,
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

describe('overpayment fee on a payoff', () => {
  it('is charged only on what the overpayment really repaid', () => {
    const terms = loan({ amount: 10_000, months: 12, rate: 5 });
    const fee = { percent: 1, until: null };
    const r = simulate(
      terms,
      [],
      { amount: 50_000, monthly: false, effect: 'shorter', from: '2024-03-01' },
      fee,
    );
    const repaid = schedule(terms, [
      { type: 'overpayment', date: '2024-03-01', amount: 50_000, effect: 'shorter' },
    ])[1].overpayment;
    expect(repaid).toBe(8367.8);
    expect(r.fee).toBe(83.68);
    expect(r.net).toBe(Math.round((r.savedInterest - 83.68) * 100) / 100);
  });

  it('is charged once on monthly overpayments that end the loan early', () => {
    const terms = loan({ amount: 10_000, firstDue: '2024-01-01', months: 12, rate: 5, kind: 'decreasing' });
    const r = simulate(
      terms,
      [],
      { amount: 5_000, monthly: true, effect: 'shorter', from: '2024-03-01' },
      { percent: 1, until: null },
    );
    const after = schedule(
      terms,
      ['2024-03-01', '2024-04-01'].map((date) => ({
        type: 'overpayment' as const,
        date,
        amount: 5_000,
        effect: 'shorter' as const,
      })),
    );
    expect(after.map((x) => [x.date, x.overpayment, x.balance]).slice(2)).toEqual([
      ['2024-03-01', 5000, 2500.01],
      ['2024-04-01', 1666.68, 0],
    ]);
    expect(r.fee).toBe(66.67);
  });
});

describe('grosze', () => {
  it('a schedule from the 31st crosses the year end and keeps the 31st after February', () => {
    const terms = loan({ amount: 1000, firstDue: '2027-12-31', months: 4, rate: 12 });
    const rows = schedule(terms);
    expect(rows.map((r) => [r.date, r.payment, r.interest, r.balance])).toEqual([
      ['2027-12-31', 256.28, 10, 753.72],
      ['2028-01-31', 256.28, 7.54, 504.98],
      ['2028-02-29', 256.28, 5.05, 253.75],
      ['2028-03-31', 256.29, 2.54, 0],
    ]);
    expectRepaid(terms, rows);
    const decreasing = schedule({ ...terms, kind: 'decreasing' });
    expect(decreasing.map((r) => r.payment)).toEqual([260, 257.5, 255, 252.5]);
  });

  it('a rate change on New Year’s Eve counts from that installment', () => {
    const terms = loan({ amount: 1000, firstDue: '2027-11-30', months: 4, rate: 12 });
    const rows = schedule(terms, [{ type: 'rate', date: '2027-12-30', rate: 0 }]);
    expect(rows.map((r) => [r.date, r.rate, r.interest])).toEqual([
      ['2027-11-30', 12, 10],
      ['2027-12-30', 0, 0],
      ['2028-01-30', 0, 0],
      ['2028-02-29', 0, 0],
    ]);
    expectRepaid(terms, rows);
  });

  it('rounds half a grosz of interest up and reads float amounts to the grosz', () => {
    expect(schedule(loan({ amount: 1000.5, months: 2, rate: 12 }))[0].interest).toBe(10.01);
    const terms = loan({ amount: 0.1 + 0.2, months: 3, rate: 0 });
    const rows = schedule(terms);
    expect(rows.map((r) => r.payment)).toEqual([0.1, 0.1, 0.1]);
    expectRepaid({ ...terms, amount: 0.3 }, rows);
  });

  it('decreasing installments of less than a grosz each still pay one grosz a month', () => {
    const terms = loan({ amount: 0.02, months: 12, rate: 0, kind: 'decreasing' });
    const rows = schedule(terms);
    expect(rows.map((r) => r.principal)).toEqual([0.01, 0.01]);
    expectRepaid(terms, rows);
  });
});

describe('nothing to repay', () => {
  it('a zero or negative amount gives no installments', () => {
    expect(schedule(loan({ amount: 0 }))).toEqual([]);
    expect(schedule(loan({ amount: -100 }))).toEqual([]);
    expect(totals([])).toEqual({ interest: 0, overpayments: 0, count: 0, end: null });
  });

  it('status without installments and after the last one', () => {
    const none = status(loan({ amount: 0 }), [], '2026-12-22');
    expect(none).toMatchObject({
      balance: 0,
      paidCount: 0,
      leftCount: 0,
      current: null,
      next: null,
      last: null,
    });
    const terms = loan({ amount: 1200, months: 12, rate: 0 });
    const rows = schedule(terms);
    const after = status(terms, rows, '2025-01-01');
    expect(after).toMatchObject({
      balance: 0,
      paidCount: 12,
      leftCount: 0,
      paidPrincipal: 1200,
      interestLeft: 0,
    });
    expect(after.current?.n).toBe(12);
    expect(after.next).toBeNull();
  });

  it('grace as long as the loan leaves one installment to repay it', () => {
    const rows = schedule(loan({ amount: 1000, months: 3, rate: 12, grace: 5 }));
    expect(rows.map((r) => r.principal)).toEqual([0, 0, 1000]);
  });

  it('a zero overpayment changes nothing and a zero balance from the bank ends the loan', () => {
    const terms = loan({ amount: 1200, months: 12, rate: 6 });
    expect(
      schedule(terms, [{ type: 'overpayment', date: '2024-02-01', amount: 0, effect: 'shorter' }]),
    ).toEqual(schedule(terms));
    for (const kind of ['equal', 'decreasing'] as const) {
      const rows = schedule({ ...terms, kind }, [
        { type: 'balance', date: '2024-02-01', amount: 0 },
        { type: 'overpayment', date: '2024-02-02', amount: 100, effect: 'lower' },
      ]);
      expect(rows).toHaveLength(1);
      expect(rows[0]).toMatchObject({ overpayment: 0, balance: 0 });
    }
  });

  it('an overpayment after the end changes nothing', () => {
    const terms = loan({ amount: 1200, months: 12, rate: 6 });
    const late: LoanEvent = { type: 'overpayment', date: '2030-01-01', amount: 500, effect: 'shorter' };
    expect(overpaymentEffect(terms, [late], late)).toEqual({
      savedInterest: 0,
      fewerMonths: 0,
      lowerPayment: 0,
    });
    const r = simulate(
      terms,
      [],
      { amount: 500, monthly: true, effect: 'lower', from: '2030-01-01' },
      {
        percent: 2,
        until: null,
      },
    );
    expect(r).toMatchObject({ savedInterest: 0, fewerMonths: 0, fee: 0, net: 0 });
    expect(r.before.payment).toBeNull();
    expect(r.after.payment).toBeNull();
  });

  it('simulating a loan of nothing gives nothing', () => {
    const r = simulate(
      loan({ amount: 0 }),
      [],
      { amount: 500, monthly: false, effect: 'shorter', from: '2024-01-01' },
      {
        percent: 1,
        until: null,
      },
    );
    expect(r).toMatchObject({ savedInterest: 0, fewerMonths: 0, fee: 0, net: 0 });
  });
});

describe('annex that pays only over the whole loan', () => {
  it('is long when the cost comes back after the annex ends', () => {
    const terms = loan({ amount: 300_000, months: 300, rate: 7.05 });
    const r = annex(terms, [], { rate: 6.9, cost: 2000, months: 60, from: '2026-12-22' })!;
    expect(r).toEqual({
      payment: 2129.92,
      newPayment: 2103.59,
      monthly: 26.33,
      payback: 76,
      periodGain: -420.2,
      wholeGain: 507.63,
      verdict: 'long',
      end: '2048-12-15',
    });
  });
});

describe('edge cases', () => {
  it('at 0% a shorter overpayment counts the installments left, so a later lower one spreads over them', () => {
    for (const kind of ['equal', 'decreasing'] as const) {
      const rows = schedule(loan({ amount: 12_000, months: 12, rate: 0, kind }), [
        { type: 'overpayment', date: '2024-01-20', amount: 3000, effect: 'shorter' },
        { type: 'overpayment', date: '2024-03-20', amount: 1000, effect: 'lower' },
      ]);
      expect(rows.map((r) => r.principal)).toEqual([
        1000, 1000, 1000, 833.33, 833.33, 833.33, 833.33, 833.33, 833.35,
      ]);
    }
  });

  it('a shorter overpayment leaving less than one installment keeps one installment after a rate change', () => {
    const rows = schedule(loan({ amount: 1200, months: 12, rate: 0 }), [
      { type: 'overpayment', date: '2024-01-20', amount: 1050, effect: 'shorter' },
      { type: 'rate', date: '2024-02-01', rate: 12 },
    ]);
    expect(rows.map((r) => [r.payment, r.interest, r.principal, r.balance])).toEqual([
      [100, 0, 100, 50],
      [50.5, 0.5, 50, 0],
    ]);
  });

  it('decreasing capital rounds half a grosz up', () => {
    const rows = schedule(loan({ amount: 2, months: 3, rate: 0, kind: 'decreasing' }));
    expect(rows.map((r) => r.principal)).toEqual([0.67, 0.67, 0.66]);
  });

  it('a hundred-year loan gets all 1200 installments', () => {
    const terms = loan({ amount: 1200, months: 1200, rate: 0 });
    const rows = schedule(terms);
    expect(rows).toHaveLength(1200);
    expectRepaid(terms, rows);
  });

  it('an installment smaller than a grosz repays nothing until the last one', () => {
    const rows = schedule(loan({ amount: 0.01, months: 3, rate: 12 }));
    expect(rows.map((r) => r.principal)).toEqual([0, 0, 0.01]);
  });

  it('a bank balance after the last installment does not reopen the loan', () => {
    const terms = loan({ amount: 1200, months: 12, rate: 0 });
    const rows = schedule(terms, [{ type: 'balance', date: '2025-01-01', amount: 100 }]);
    expect(rows).toHaveLength(12);
    expectRepaid(terms, rows);
  });

  it('an overpayment repays a last grosz', () => {
    const terms = loan({ amount: 0.02, months: 12, rate: 0, kind: 'decreasing' });
    const rows = schedule(terms, [{ type: 'overpayment', date: '2024-01-20', amount: 1, effect: 'shorter' }]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ principal: 0.01, overpayment: 0.01, balance: 0 });
  });

  it('an overpayment after a bank balance in the same month counts from that balance', () => {
    const rows = schedule(loan({ amount: 1200, months: 12, rate: 6 }), [
      { type: 'balance', date: '2024-02-01', amount: 1000 },
      { type: 'overpayment', date: '2024-02-02', amount: 100, effect: 'shorter' },
    ]);
    expect(rows[0]).toMatchObject({ overpayment: 100, balance: 900 });
  });

  it('totals add up the overpayments', () => {
    const rows = schedule(loan({ amount: 12_000, months: 12, rate: 0 }), [
      { type: 'overpayment', date: '2024-01-20', amount: 300, effect: 'shorter' },
      { type: 'overpayment', date: '2024-05-20', amount: 200.5, effect: 'lower' },
    ]);
    expect(totals(rows).overpayments).toBe(500.5);
  });

  it('status on an installment day counts it, with the overpayments in the capital paid', () => {
    const terms = loan({ amount: 12_000, months: 12, rate: 0 });
    const rows = schedule(terms, [
      { type: 'overpayment', date: '2024-02-20', amount: 500, effect: 'shorter' },
    ]);
    expect(status(terms, rows, '2024-03-15')).toMatchObject({
      paidCount: 3,
      paidPrincipal: 3500,
      paidOverpayments: 500,
      balance: 8500,
    });
  });

  it('a fixed rate ending today switches once, from tomorrow', () => {
    expect(plannedRates({ fixedUntil: '2026-12-22', forecast: 6 }, '2026-12-22')).toEqual([
      { type: 'rate', date: '2026-12-23', rate: 6 },
    ]);
  });

  it('the calculator shows the installment after an overpayment made on an installment day', () => {
    const terms = loan({ amount: 100_000, months: 120, rate: 6 });
    const r = simulate(terms, [], { amount: 10_000, monthly: false, effect: 'lower', from: '2025-01-15' });
    expect(r.before.payment).toBe(1110.21);
    expect(r.after.payment).toBe(989.3);
  });

  it('the calculator shows a zero installment in a grace period at 0%', () => {
    const terms = loan({ kind: 'decreasing', amount: 12_000, months: 15, rate: 0, grace: 3 });
    const r = simulate(terms, [], { amount: 1000, monthly: false, effect: 'shorter', from: '2024-01-20' });
    expect(r.before.payment).toBe(0);
    expect(r.after.payment).toBe(0);
  });

  it('charges the fee on an overpayment dated before the first installment', () => {
    const terms = loan({ amount: 100_000, months: 120, rate: 6 });
    const r = simulate(
      terms,
      [],
      { amount: 10_000, monthly: false, effect: 'shorter', from: '2024-01-01' },
      { percent: 1, until: null },
    );
    expect(r.fee).toBe(100);
  });

  it('charges the fee on the whole small overpayment', () => {
    const terms = loan({ amount: 100_000, months: 120, rate: 6 });
    const r = simulate(
      terms,
      [],
      { amount: 0.25, monthly: false, effect: 'shorter', from: '2025-01-20' },
      { percent: 2, until: null },
    );
    expect(r.fee).toBe(0.01);
  });

  it('an overpayment on an installment day lowers the next installment', () => {
    const terms = loan({ amount: 100_000, months: 120, rate: 6 });
    const e: LoanEvent = { type: 'overpayment', date: '2025-01-15', amount: 10_000, effect: 'lower' };
    expect(overpaymentEffect(terms, [e], e).lowerPayment).toBe(120.91);
  });

  it('an overpayment that repays the loan saves the whole next installment', () => {
    const terms = loan({ amount: 10_000, months: 12, rate: 5 });
    const e: LoanEvent = { type: 'overpayment', date: '2024-03-01', amount: 50_000, effect: 'shorter' };
    expect(overpaymentEffect(terms, [e], e).lowerPayment).toBe(schedule(terms)[2].payment);
  });
});

describe('annex edge cases', () => {
  const terms = loan({ amount: 300_000, months: 300, rate: 7.05 });
  const decreasing = loan({ kind: 'decreasing', amount: 12_000, months: 12, rate: 6 });

  it('signed on an installment day starts with the next installment', () => {
    const r = annex(decreasing, [], { rate: 5, cost: 0, months: 3, from: '2024-03-15' })!;
    expect(r).toMatchObject({ payment: 1045, newPayment: 1037.5, monthly: 7.5 });
  });

  it('signed before the first installment starts with it', () => {
    const r = annex(decreasing, [], { rate: 5, cost: 0, months: 3, from: '2024-01-01' })!;
    expect(r).toMatchObject({ payment: 1060, newPayment: 1050, monthly: 10 });
  });

  it('keeps the overpayments', () => {
    const events: LoanEvent[] = [
      { type: 'overpayment', date: '2027-03-20', amount: 50_000, effect: 'shorter' },
    ];
    const r = annex(terms, events, { rate: 7.05, cost: 0, months: 12, from: '2026-12-22' })!;
    expect(r.end).toBe(schedule(terms, events).at(-1)!.date);
    expect(r.wholeGain).toBe(0);
  });

  it('a one-grosz lower installment at no cost pays back in one', () => {
    const small = loan({ amount: 10_000, months: 120, rate: 6 });
    const r = annex(small, [], { rate: 5.997, cost: 0, months: 12, from: '2026-12-22' })!;
    expect(r.monthly).toBe(0.01);
    expect(r.payback).toBe(1);
  });

  it('pays when the cost comes back exactly in the last installment of the annex', () => {
    const r = annex(terms, [], { rate: 6.5, cost: 95.78 * 12, months: 12, from: '2026-12-22' })!;
    expect(r).toMatchObject({ monthly: 95.78, payback: 12, periodGain: 0, verdict: 'pays' });
  });

  it('is long from one grosz of whole gain and no at zero', () => {
    const sign = (cost: number) => annex(terms, [], { rate: 6.9, cost, months: 60, from: '2026-12-22' })!;
    expect(sign(2507.62)).toMatchObject({ wholeGain: 0.01, verdict: 'long' });
    expect(sign(2507.63)).toMatchObject({ wholeGain: 0, verdict: 'no' });
  });
});

/** Invented: a fee added to the principal, three tranches, half a year of interest only, then a contract installment. */
const TRANCHES: LoanTerms = {
  amount: 205_000,
  firstDue: '2026-02-10',
  months: 120,
  rate: 6,
  kind: 'equal',
  grace: 6,
  dayCount: '30/360',
  workingDays: true,
  payouts: [
    { date: '2026-01-28', amount: 5_000 },
    { date: '2026-03-20', amount: 120_000 },
    { date: '2026-06-02', amount: 80_000 },
  ],
};

describe('a loan paid out in tranches', () => {
  const rows = schedule(TRANCHES);
  it('counts interest of each tranche from its own day to the working day of the installment', () => {
    expect(rows.slice(0, 7).map((r) => [r.date, r.interest, r.principal, r.balance])).toEqual([
      // 12 days of 5 000.
      ['2026-02-10', 10, 0, 5_000],
      ['2026-03-10', 25, 0, 5_000],
      // 30 days of 5 000 and 20 of 120 000.
      ['2026-04-10', 425, 0, 125_000],
      // 10 May is a Sunday, 10 June is not a day off.
      ['2026-05-11', 645.83, 0, 125_000],
      ['2026-06-10', 710.83, 0, 205_000],
      ['2026-07-10', 1_025, 0, 205_000],
      ['2026-08-10', 1_025, 1_338.54, 203_661.46],
    ]);
  });
  it('repays the whole of it in the months of the contract', () => {
    expect(rows).toHaveLength(120);
    expect(rows.at(-1)!.balance).toBe(0);
    expect(rows.reduce((s, r) => s + r.principal, 0)).toBeCloseTo(205_000, 2);
  });
  it('keeps the installment of the contract until something changes it', () => {
    const own = schedule({ ...TRANCHES, payment: 2_400 });
    expect(own[6]!.payment).toBe(2_400);
    expect(own[50]!.payment).toBe(2_400);
    const after = schedule({ ...TRANCHES, payment: 2_400 }, [{ type: 'rate', date: '2027-01-01', rate: 5 }]);
    expect(after[10]!.payment).toBe(2_400);
    expect(after[11]!.payment).not.toBe(2_400);
  });
  it('counts the installment from the whole amount granted while a part waits to be paid out', () => {
    const waiting = schedule({ ...TRANCHES, amount: 255_000 });
    // The installment of 255 000, the interest of 205 000: the principal falls faster and the loan ends sooner.
    expect(waiting[6]!.payment).toBe(Math.round(annuity(255_000, 0.005, 114) * 100) / 100);
    expect(waiting[6]!.interest).toBe(1_025);
    expect(waiting.length).toBeLessThan(120);
    expect(waiting.at(-1)!.balance).toBe(0);
    const early = schedule({ ...TRANCHES, grace: 0 });
    expect(early[0]!.payment).toBe(early[5]!.payment);
  });
  it('counts it again from what is left when the fixed rate ends', () => {
    const rows = schedule({ ...TRANCHES, amount: 255_000 }, [{ type: 'rate', date: '2029-02-10', rate: 7 }]);
    const i = rows.findIndex((r) => r.rate === 7);
    expect(rows[i]!.payment).toBe(Math.round(annuity(rows[i - 1]!.balance, 0.07 / 12, 120 - i) * 100) / 100);
    expect(rows).toHaveLength(120);
    expect(rows.at(-1)!.balance).toBe(0);
  });
  it('knows what is owed between installments, without tranches to come', () => {
    const owed = (day: string) => status(TRANCHES, rows, day).balance;
    expect(owed('2026-01-20')).toBe(0);
    expect(owed('2026-01-28')).toBe(5_000);
    expect(owed('2026-03-19')).toBe(5_000);
    expect(owed('2026-03-20')).toBe(125_000);
    expect(owed('2026-06-10')).toBe(205_000);
  });
  it('counts days as they are when the contract says so', () => {
    const t = { ...TRANCHES, grace: 0, payouts: [{ date: '2026-01-10', amount: 365_000 }] };
    expect(schedule({ ...t, dayCount: 'act/365' })[0]!.interest).toBe(1_860);
    expect(schedule({ ...t, dayCount: 'act/360' })[0]!.interest).toBe(1_885.83);
    expect(schedule({ ...t, dayCount: '30/360' })[0]!.interest).toBe(1_825);
  });
});

describe('owedOn', () => {
  it('today says the same as the status of the loan', () => {
    const terms = loan({ amount: 50_000, months: 60 });
    const paid = [{ type: 'overpayment', date: '2024-05-02', amount: 4000, effect: 'lower' } as const];
    const rows = schedule(terms, paid);
    for (const day of ['2024-01-15', '2024-05-01', '2024-05-02', '2025-08-20', '2030-01-01']) {
      const known = paid.filter((e) => e.date <= day);
      expect(owedOn(terms, rows, paid, day), day).toBe(status(terms, schedule(terms, known), day).balance);
    }
  });

  it('counts tranches from the day each was paid out, and a contract signed earlier than the first installment', () => {
    const terms = loan({
      amount: 100_000,
      firstDue: '2024-06-15',
      payouts: [
        { date: '2024-05-10', amount: 40_000 },
        { date: '2024-06-20', amount: 60_000 },
      ],
    });
    const rows = schedule(terms);
    const at = (day: string) => owedOn(terms, rows, [], day);
    expect([at('2024-05-09'), at('2024-05-10')]).toEqual([0, 40_000]);
    expect(at('2024-06-20')).toBeCloseTo(rows[0]!.balance + 60_000, 2);
    const signed = { ...loan({ amount: 1000 }), signed: '2023-10-01' };
    expect(owedOn(signed, schedule(signed), [], '2023-09-30')).toBe(0);
    expect(owedOn(signed, schedule(signed), [], '2023-10-01')).toBe(1000);
  });
});
