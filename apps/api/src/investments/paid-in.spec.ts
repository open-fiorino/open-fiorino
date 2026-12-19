import { describe, expect, it } from 'vitest';
import { type MoneyOp, moneyLines, ownTransfers } from './paid-in.js';

const op = (accountId: number, type: string, date: string, amount: number, currency = 'PLN'): MoneyOp => ({
  accountId,
  type,
  date,
  amount,
  currency,
});
const rate = (c: string) => (c === 'USD' ? 4 : 1);
const none = new Set<number>();
const DAYS = ['2026-01-01', '2026-01-02', '2026-01-05', '2026-01-06'];

describe('ownTransfers', () => {
  it('pairs money that left one account and came to another', () => {
    const out = op(1, 'withdrawal', '2026-01-02', -500);
    const into = op(2, 'deposit', '2026-01-05', 500);
    expect([...ownTransfers([out, into], rate)]).toEqual([[into, out]]);
  });
  it('allows for the rate of an exchange, not for another amount, account or week', () => {
    const out = op(1, 'withdrawal', '2026-01-02', -404);
    const fits = (o: MoneyOp) => ownTransfers([out, o], rate).size;
    expect(fits(op(2, 'deposit', '2026-01-02', 100, 'USD'))).toBe(1);
    expect(fits(op(2, 'deposit', '2026-01-02', 90, 'USD'))).toBe(0);
    expect(fits(op(2, 'deposit', '2026-01-02', 403))).toBe(0);
    expect(fits(op(1, 'deposit', '2026-01-02', 404))).toBe(0);
    expect(fits(op(2, 'deposit', '2026-01-08', 404))).toBe(0);
  });
  it('uses each withdrawal once, the nearest first', () => {
    const a = op(1, 'withdrawal', '2026-01-02', -100);
    const b = op(1, 'withdrawal', '2026-01-04', -100);
    const into = op(2, 'deposit', '2026-01-04', 100);
    const again = op(2, 'deposit', '2026-01-05', 100);
    expect([...ownTransfers([a, b, into, again], rate).values()]).toEqual([b, a]);
  });
});

describe('moneyLines', () => {
  it('counts free cash and own money day by day', () => {
    const { lines } = moneyLines(
      [
        op(1, 'deposit', '2025-12-30', 1000),
        op(1, 'buy', '2026-01-01', -600),
        op(1, 'dividend', '2026-01-02', 10),
        op(1, 'withdrawal', '2026-01-05', -200),
      ],
      DAYS,
      rate,
      none,
      none,
    );
    expect(lines).toEqual({
      cash: [400, 410, 210, 210],
      paid: [1000, 1000, 800, 800],
      flows: [
        { date: '2025-12-30', amount: 1000 },
        { date: '2026-01-05', amount: -200 },
      ],
    });
  });
  it('leaves transfers between own accounts out and keeps the money on its way', () => {
    const { lines } = moneyLines(
      [
        op(1, 'deposit', '2026-01-01', 1000),
        op(1, 'withdrawal', '2026-01-02', -400),
        op(2, 'deposit', '2026-01-05', 400),
      ],
      DAYS,
      rate,
      none,
      none,
    );
    expect(lines!.paid).toEqual([1000, 1000, 1000, 1000]);
    expect(lines!.cash).toEqual([1000, 1000, 1000, 1000]);
  });
  it('names accounts whose deposits are not known', () => {
    const ops = [op(1, 'deposit', '2026-01-01', 1000), op(2, 'buy', '2026-01-02', -5)];
    expect(moneyLines(ops, DAYS, rate, none, none)).toEqual({ lines: null, missing: [2] });
    expect(moneyLines(ops, DAYS, rate, new Set([1]), new Set([2])).missing).toEqual([1]);
    expect(moneyLines([], DAYS, rate, none, none)).toEqual({ lines: null, missing: [] });
  });
  it('moves paid money to the prices of each day', () => {
    const { lines } = moneyLines([op(1, 'deposit', '2026-01-01', 100)], DAYS, rate, none, none, (d) =>
      d < '2026-01-05' ? 1 : 1.1,
    );
    expect(lines!.paid.map((x) => Math.round(x))).toEqual([100, 100, 110, 110]);
    expect(lines!.cash).toEqual([100, 100, 100, 100]);
  });
});
