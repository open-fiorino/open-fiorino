import { describe, expect, it } from 'vitest';
import { type Cost, costSums, payoutsOf } from './costs.js';

const cost = (o: Partial<Cost>): Cost => ({
  kind: 'life',
  amount: 50,
  way: 'monthly',
  date: '2026-01-31',
  until: null,
  ...o,
});

describe('costs of a loan', () => {
  it('joins the ones added to the principal with the tranches', () => {
    const l = {
      payouts: [{ date: '2026-03-01', amount: 100 }],
      costs: [cost({ way: 'added', amount: 7 }), cost({})],
    };
    expect(payoutsOf(l)).toEqual([
      { date: '2026-01-31', amount: 7 },
      { date: '2026-03-01', amount: 100 },
    ]);
    expect(payoutsOf({ ...l, payouts: [] })).toEqual([]);
  });
  it('adds up what is paid beside the installments', () => {
    const sum = (...c: Cost[]) => costSums(c, '2027-01-31').beside;
    expect(sum(cost({}))).toBe(650);
    expect(sum(cost({ until: '2026-03-30' }))).toBe(100);
    expect(sum(cost({ way: 'yearly', amount: 300 }))).toBe(600);
    expect(sum(cost({ way: 'once', amount: 400 }), cost({ way: 'added', amount: 999 }))).toBe(400);
    expect(sum(cost({ date: '2028-01-01' }))).toBe(0);
    expect(costSums([cost({ way: 'added', amount: 999 }), cost({})], null)).toEqual({
      added: 999,
      beside: 0,
    });
  });
});
