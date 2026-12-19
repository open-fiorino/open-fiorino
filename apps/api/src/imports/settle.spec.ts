import { describe, expect, it } from 'vitest';
import type { ParsedOp } from './adapters/adapter.js';
import { pairTrades, redeem, sameSecurity, type SavedTrade } from './settle.js';

const op = (o: Partial<ParsedOp>): ParsedOp => ({
  externalId: 'a',
  type: 'buy',
  rawType: '',
  time: '2026-03-02T00:00:00',
  symbol: 'ABC.PL',
  name: 'ABC',
  quantity: 10,
  price: 50,
  amount: -500,
  comment: '',
  ...o,
});
const saved = (o: Partial<SavedTrade>): SavedTrade => ({
  externalId: 's',
  symbol: 'ABC.PL',
  type: 'buy',
  day: '2026-03-02',
  quantity: 10,
  price: 50,
  dayOnly: false,
  ...o,
});

describe('sameSecurity', () => {
  const known = [{ name: 'FOREST' }, { name: 'FORESTER' }, { name: 'RIVER' }, { name: 'AB' }];
  it('takes the same name first, then the only similar one', () => {
    expect(sameSecurity('forest', known)?.name).toBe('FOREST');
    expect(sameSecurity('RIVERA', known)?.name).toBe('RIVER');
    expect(sameSecurity('RIVE', known)?.name).toBe('RIVER');
  });
  it('does not guess between two or from a very short name', () => {
    expect(sameSecurity('FORES', known)).toBeNull();
    expect(sameSecurity('ABCD', known)).toBeNull();
    expect(sameSecurity('LAKE', known)).toBeNull();
  });
});

describe('pairTrades', () => {
  it('leaves out a day-only trade already saved with its time, once for each', () => {
    const file = [
      op({ externalId: 'd1', dayOnly: true }),
      op({ externalId: 'd2', dayOnly: true }),
      op({ externalId: 'd3', dayOnly: true, price: 50.01 }),
      op({ externalId: 'd4', dayOnly: true, type: 'dividend' }),
    ];
    expect([...pairTrades(file, [saved({})]).skip]).toEqual(['d1']);
    expect([...pairTrades(file, [saved({}), saved({ externalId: 't' })]).skip]).toEqual(['d1', 'd2']);
  });
  it('replaces a saved day-only trade when the file brings its time', () => {
    const file = [op({ externalId: 'x', time: '2026-03-02T10:11:12' })];
    const day = saved({ externalId: 'day:1', dayOnly: true });
    expect([...pairTrades(file, [day]).replace]).toEqual(['day:1']);
    // The same file again pairs with nothing: its rows are saved already.
    expect(pairTrades(file, [saved({ externalId: 'x' }), day]).replace.size).toBe(0);
  });
  it('never pairs two rows of the same kind of export', () => {
    expect(pairTrades([op({ externalId: 'x' })], [saved({})])).toEqual({
      skip: new Set(),
      replace: new Set(),
    });
  });
});

describe('redeem', () => {
  const paid = (amount: number) =>
    op({ type: 'sell', redemption: true, quantity: null, price: null, amount });
  const parts = (amount: number, held: number, price: number | null) =>
    redeem(paid(amount), held, price).map((o) => [o.type, o.quantity, o.price, o.amount]);
  it('splits nominal value and the last interest', () => {
    expect(parts(1020.8, 10, 99.5)).toEqual([
      ['sell', 10, 100, 1000],
      ['interest', null, null, 20.8],
    ]);
    expect(parts(6124.8, 60, 101)).toEqual([
      ['sell', 60, 100, 6000],
      ['interest', null, null, 124.8],
    ]);
    expect(parts(2000, 2, 1012)).toEqual([['sell', 2, 1000, 2000]]);
  });
  it('sells only what was paid back', () => {
    expect(parts(510, 10, 100)).toEqual([
      ['sell', 5, 100, 500],
      ['interest', null, null, 10],
    ]);
  });
  it('takes a nominal of 100 when the purchase is not known', () => {
    expect(parts(306, 0, null)).toEqual([
      ['sell', 3, 100, 300],
      ['interest', null, null, 6],
    ]);
    expect(parts(40, 0, null)).toEqual([['interest', null, null, 40]]);
  });
});
