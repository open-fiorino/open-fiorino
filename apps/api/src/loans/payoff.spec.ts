import { describe, expect, it } from 'vitest';
import { type LoanEvent, type LoanTerms, schedule, totals } from './engine.js';
import { type Debt, payoff } from './payoff.js';

const terms = (o: Partial<LoanTerms> = {}): LoanTerms => ({
  amount: 100_000,
  firstDue: '2026-01-10',
  months: 120,
  rate: 7.3,
  kind: 'equal',
  ...o,
});
const debt = (id: number, t: LoanTerms, events: LoanEvent[] = [], fee: Debt['fee'] = null): Debt => ({
  id,
  kind: t.kind,
  balance: t.amount,
  rows: schedule(t, events),
  fee,
});

describe('payoff', () => {
  it('without a strategy repeats the schedules to the grosz', () => {
    const t = [terms(), terms({ kind: 'decreasing', months: 60, rate: 9, grace: 6 })];
    const p = payoff(t.map((x, i) => debt(i + 1, x)));
    const sum = t.reduce((s, x) => s + totals(schedule(x)).interest, 0);
    expect(p.interest).toBeCloseTo(sum, 2);
    expect(p).toMatchObject({ months: 120, end: '2035-12', fees: 0 });
    expect(p.loans).toEqual([
      { id: 2, end: '2030-12' },
      { id: 1, end: '2035-12' },
    ]);
    expect(p.balance.at(-1)).toEqual({ month: '2035-12', total: 0 });
  });

  it('follows a change of the rate', () => {
    const t = terms({ months: 24 });
    const events: LoanEvent[] = [{ type: 'rate', date: '2026-06-01', rate: 4 }];
    expect(payoff([debt(1, t, events)]).interest).toBeCloseTo(totals(schedule(t, events)).interest, 2);
  });

  it('one loan with extra money ends like the schedule with the same monthly overpayment', () => {
    const t = terms();
    const events = schedule(t).map((r) => ({
      type: 'overpayment' as const,
      date: r.date,
      amount: 500,
      effect: 'shorter' as const,
    }));
    const own = schedule(t, events);
    const p = payoff([debt(1, t)], 500, 'avalanche');
    expect(p.months).toBe(own.length);
    expect(Math.abs(p.interest - totals(own).interest)).toBeLessThan(20);
  });

  it('avalanche costs less interest, snowball ends the first loan sooner', () => {
    const big = terms({ amount: 40_000, months: 60, rate: 14 });
    const small = terms({ amount: 8_000, months: 60, rate: 6 });
    const debts = [debt(1, big), debt(2, small)];
    const now = payoff(debts);
    const a = payoff(debts, 400, 'avalanche');
    const s = payoff(debts, 400, 'snowball');
    expect(a.interest).toBeLessThan(s.interest);
    expect(s.interest).toBeLessThan(now.interest);
    expect(s.loans[0]!.id).toBe(2);
    expect(s.loans[0]!.end < a.loans[0]!.end).toBe(true);
    expect(a.months).toBeLessThan(now.months);
  });

  it('moves the installment of a repaid loan to the next one also without extra money', () => {
    const debts = [debt(1, terms({ months: 12, amount: 6000 })), debt(2, terms({ months: 60 }))];
    expect(payoff(debts, 0, 'snowball').months).toBeLessThan(payoff(debts).months);
  });

  it('counts the fee of the bank while it applies', () => {
    const t = terms({ months: 24, amount: 10_000 });
    const p = payoff([debt(1, t, [], { percent: 3, until: '2026-02-28' })], 1000, 'avalanche');
    expect(p.fees).toBe(60);
  });

  it('is empty without debts', () => {
    expect(payoff([], 100, 'snowball')).toMatchObject({ end: null, months: 0, balance: [] });
  });

  it('waits for a loan whose first installment is later', () => {
    const later = terms({ firstDue: '2026-04-10', months: 12, amount: 1200, rate: 0 });
    const p = payoff([debt(1, terms({ months: 2, amount: 200, rate: 0 })), debt(2, later)]);
    expect(p.balance.slice(0, 4).map((b) => b.total)).toEqual([1300, 1200, 1200, 1100]);
    expect(p.end).toBe('2027-03');
  });

  it('breaks a tie of rates by the smaller balance, then by the older loan', () => {
    const same = (id: number, amount: number) => debt(id, terms({ amount, months: 60, rate: 8 }));
    const first = (debts: Debt[]) => payoff(debts, 300, 'avalanche').loans[0]!.id;
    expect(first([same(1, 9000), same(2, 5000)])).toBe(2);
    expect(first([same(4, 5000), same(3, 5000)])).toBe(3);
  });

  it('takes in tranches still to come and interest counted by days', () => {
    const t = terms({
      amount: 200_000,
      grace: 3,
      dayCount: 'act/365',
      workingDays: true,
      firstDue: '2026-01-31',
      payouts: [
        { date: '2025-12-31', amount: 120_000 },
        { date: '2026-03-15', amount: 80_000 },
      ],
    });
    const rows = schedule(t);
    const p = payoff([{ ...debt(1, t), balance: 120_000 }]);
    expect(p.interest).toBeCloseTo(totals(rows).interest, 2);
    expect(p.months).toBe(rows.length);
    expect(p.balance.at(-1)!.total).toBe(0);
    expect(payoff([{ ...debt(1, t), balance: 120_000 }], 500, 'avalanche').interest).toBeLessThan(p.interest);
  });
});
