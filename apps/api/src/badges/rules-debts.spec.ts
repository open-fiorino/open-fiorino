import { describe, expect, it } from 'vitest';
import { type LoanTerms, schedule } from '../loans/engine.js';
import type { BadgeId } from './catalogue.js';
import { debtBadges, type LoanFacts, owed } from './rules-debts.js';

const TERMS = { amount: 120_000, firstDue: '2020-01-10', months: 120, rate: 6, kind: 'equal' } as LoanTerms;
function loan(more: Partial<LoanFacts> & { rate?: number } = {}): LoanFacts {
  const terms = { ...TERMS, rate: more.rate ?? TERMS.rate };
  const overpaid = more.overpaid ?? [];
  return {
    amount: terms.amount,
    from: '2019-12-10',
    rows: schedule(
      terms,
      overpaid.map((o) => ({ type: 'overpayment' as const, ...o, effect: 'shorter' as const })),
    ),
    plain: overpaid.length ? schedule(terms, []) : [],
    rates: [],
    rate: terms.rate,
    ...more,
    overpaid,
  };
}
const got = (loans: LoanFacts[], today: string, badge: BadgeId) =>
  debtBadges(loans, today).filter((e) => e.badge === badge);

describe('badges about loans', () => {
  it('gives nothing without loans or before the first installment', () => {
    expect(debtBadges([], '2026-01-01')).toEqual([]);
    expect(debtBadges([loan()], '2019-12-31')).toEqual([]);
  });

  it('knows what is owed on a day', () => {
    expect(owed(loan(), '2019-12-31')).toBe(120_000);
    expect(owed(loan(), '2029-12-31')).toBe(0);
  });

  it('paidOffLoan: a quarter, a half and all of the principal', () => {
    const l = loan();
    const quarter = l.rows.find((r) => r.balance <= 90_000)!.date;
    expect(got([l], quarter, 'paidOffLoan').map((e) => e.on)).toEqual([quarter]);
    const before = l.rows[l.rows.findIndex((r) => r.date === quarter) - 1]!.date;
    expect(got([l], before, 'paidOffLoan')).toEqual([]);
    expect(got([l], '2030-01-01', 'paidOffLoan')).toHaveLength(3);
  });

  it('debtFree: every loan, not one of several', () => {
    const long = loan({ rate: 5 });
    long.rows = schedule({ ...TERMS, months: 240 }, []);
    expect(got([loan(), long], '2030-01-01', 'debtFree')).toEqual([]);
    expect(got([loan()], '2029-12-01', 'debtFree')).toEqual([]);
    expect(got([loan()], '2030-01-01', 'debtFree').map((e) => e.on)).toEqual(['2029-12-10']);
  });

  it('turningPoint: the first installment with more principal than interest, after ones without', () => {
    const dear = loan({ rate: 12 });
    const i = dear.rows.findIndex((r) => r.principal > r.interest);
    expect(i).toBeGreaterThan(0);
    expect(got([dear], dear.rows[i]!.date, 'turningPoint')).toHaveLength(1);
    expect(got([dear], dear.rows[i - 1]!.date, 'turningPoint')).toEqual([]);
    // From the start there was more principal: nothing turned.
    expect(got([loan({ rate: 1 })], '2025-01-01', 'turningPoint')).toEqual([]);
  });

  it('firstOverpayment and bigOverpayment: ten installments at once', () => {
    const payment = loan().rows[0]!.payment;
    const small = loan({ overpaid: [{ date: '2021-03-01', amount: payment * 10 - 0.01 }] });
    const big = loan({ overpaid: [{ date: '2021-03-01', amount: payment * 10 }] });
    expect(got([small], '2021-02-28', 'firstOverpayment')).toEqual([]);
    expect(got([small], '2021-03-01', 'firstOverpayment').map((e) => e.on)).toEqual(['2021-03-01']);
    expect(got([small], '2022-01-01', 'bigOverpayment')).toEqual([]);
    expect(got([big], '2022-01-01', 'bigOverpayment')).toHaveLength(1);
  });

  it('shorterLoan and savedInterest: against the loan without overpayments', () => {
    const l = loan({ overpaid: [{ date: '2021-03-01', amount: 40_000 }] });
    expect(got([l], '2021-03-02', 'shorterLoan')).toHaveLength(2);
    expect(got([l], '2021-03-02', 'savedInterest')).toHaveLength(2);
    const tiny = loan({ overpaid: [{ date: '2021-03-01', amount: 500 }] });
    expect(got([tiny], '2022-01-01', 'shorterLoan')).toEqual([]);
    expect(got([tiny], '2022-01-01', 'savedInterest')).toEqual([]);
    expect(got([{ ...l, plain: [] }], '2022-01-01', 'savedInterest')).toEqual([]);
  });

  it('mostExpensiveFirst: only with another, cheaper loan still open', () => {
    const overpaid = [{ date: '2021-03-01', amount: 1000 }];
    const cheap = loan({ rate: 3 });
    expect(got([loan({ overpaid })], '2022-01-01', 'mostExpensiveFirst')).toEqual([]);
    expect(got([loan({ overpaid }), cheap], '2022-01-01', 'mostExpensiveFirst')).toHaveLength(1);
    expect(got([loan(), loan({ rate: 3, overpaid })], '2022-01-01', 'mostExpensiveFirst')).toEqual([]);
    expect(got([loan({ overpaid }), loan()], '2022-01-01', 'mostExpensiveFirst')).toEqual([]);
  });

  it('betterTerms: a lower rate than before, already in force', () => {
    const rates = (...all: [string, number][]) =>
      loan({ rates: all.map(([date, rate]) => ({ date, rate })) });
    expect(got([rates(['2021-01-01', 7])], '2022-01-01', 'betterTerms')).toEqual([]);
    expect(got([rates(['2021-01-01', 7], ['2021-06-01', 6.5])], '2022-01-01', 'betterTerms')).toHaveLength(1);
    expect(got([rates(['2021-01-01', 5.5])], '2020-12-31', 'betterTerms')).toEqual([]);
  });
});
