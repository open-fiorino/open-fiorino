import { describe, expect, it } from 'vitest';
import { fromGrosze, grosze, round, round2, sumMoney } from './money.js';

describe('money', () => {
  it('rounds half a grosz away from zero, the same for gains and losses', () => {
    expect(round2(4.885)).toBe(4.89);
    expect(round2(-4.885)).toBe(-4.89);
    expect(grosze(-0.005)).toBe(-1);
    expect(grosze(0.004)).toBe(0);
  });

  it('is not fooled by binary fractions', () => {
    expect(round2(1.005)).toBe(1.01);
    expect(grosze(1.005)).toBe(101);
    expect(round2(0.1 + 0.2)).toBe(0.3);
    expect(round2(1234567.125)).toBe(1234567.13);
  });

  it('gives whole amounts without the slow way and the same as it', () => {
    const slow = (x: number) => Math.sign(x) * Math.round(Number((Math.abs(x) * 100).toPrecision(15))) || 0;
    for (let i = -20_000; i <= 20_000; i++) {
      for (const x of [i / 100, i / 1000, i * 1.17, i / 3]) expect(grosze(x)).toBe(slow(x));
    }
  });

  it('never gives minus zero', () => {
    expect(Object.is(round2(-0.001), 0)).toBe(true);
    expect(Object.is(grosze(-0), 0)).toBe(true);
  });

  it('rounds to any number of places', () => {
    expect(round(2.34565, 4)).toBe(2.3457);
    expect(round(-2.5, 0)).toBe(-3);
    expect(round(7.125)).toBe(7.13);
  });

  it('adds up in grosze', () => {
    expect(sumMoney(Array(10).fill(0.1))).toBe(1);
    expect(sumMoney([])).toBe(0);
    expect(fromGrosze(grosze(19.99))).toBe(19.99);
  });
});
