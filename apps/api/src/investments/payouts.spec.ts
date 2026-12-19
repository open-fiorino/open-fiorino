import { describe, expect, it } from 'vitest';
import { type CashOp, costs, isTurnover, payouts } from './payouts.js';

let id = 0;
const op = (type: string, amount: number, o: Partial<CashOp> = {}): CashOp => ({
  id: ++id,
  accountId: 1,
  instrumentId: 7,
  type,
  date: '2026-03-02',
  amount,
  currency: 'PLN',
  ...o,
});

describe('payouts', () => {
  it('shares the tax of a day among the payouts of one security', () => {
    const { rows, loose } = payouts([
      op('dividend', 30),
      op('dividend', 70),
      op('tax', -19),
      op('interest', 10, { instrumentId: null }),
      op('tax', -1.9, { instrumentId: null }),
      op('tax', -5, { date: '2026-03-03' }),
      op('fee', -1),
    ]);
    expect(rows.map((r) => [r.kind, r.gross, Math.round(r.tax * 100) / 100])).toEqual([
      ['dividend', 30, 5.7],
      ['dividend', 70, 13.3],
      ['interest', 10, 1.9],
    ]);
    expect(loose.map((o) => o.amount)).toEqual([-5]);
  });
  it('does not take interest paid by the holder for income', () => {
    expect(payouts([op('interest', -3)]).rows).toEqual([]);
  });
});

describe('costs', () => {
  it('tells commissions, other fees and interest paid apart and takes refunds off', () => {
    const list = costs([
      op('fee', -5),
      op('fee', 2),
      op('fee', -10, { instrumentId: null }),
      op('interest', -3, { instrumentId: null }),
      op('interest', 4),
      op('tax', -7),
      op('buy', -100),
    ]);
    expect(list.map((c) => [c.kind, c.amount])).toEqual([
      ['commission', 5],
      ['commission', -2],
      ['other', 10],
      ['interest', 3],
    ]);
  });
  it('counts purchases and sales as turnover, not redemptions', () => {
    expect(
      [op('buy', -1), op('sell', 1), op('sell', 1, { redemption: true }), op('fee', -1)].map(isTurnover),
    ).toEqual([true, true, false, false]);
  });
});
