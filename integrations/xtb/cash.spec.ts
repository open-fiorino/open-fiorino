import { describe, expect, it } from 'vitest';
import { parseTrade } from './cash.js';

describe('parseTrade', () => {
  it('takes the executed part of an order', () => {
    expect(parseTrade('OPEN BUY 0.2301/2.2301 @ 10.485')).toEqual({
      side: 'buy',
      quantity: 0.2301,
      price: 10.485,
    });
  });

  it('reads the ticker inside the trade comment', () => {
    expect(parseTrade('OPEN BUY AAA.PL 2 @ 89.00')).toEqual({ side: 'buy', quantity: 2, price: 89 });
    expect(parseTrade('CLOSE BUY 11B.PL 3/7.5 @ 181.20')).toEqual({
      side: 'sell',
      quantity: 3,
      price: 181.2,
    });
    expect(parseTrade('OPEN BUY BBB.US 0.0871 @ 111.31')?.quantity).toBe(0.0871);
  });
  it('refuses comments that are not a trade or have no shares', () => {
    expect(parseTrade('OPEN BUY 0 @ 10')).toBeNull();
    expect(parseTrade('OPEN BUY . @ 10')).toBeNull();
    expect(parseTrade('Profit of position #1')).toBeNull();
    expect(parseTrade('close sell 1,000.5 @ 1,234.50')).toEqual({
      side: 'sell',
      quantity: 1000.5,
      price: 1234.5,
    });
  });
});
