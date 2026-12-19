import { describe, expect, it } from 'vitest';
import { schedule, simulate, type Simulation } from './engine.js';
import { afterTax, lines, needed } from './saving.js';

const LOAN = { amount: 120_000, firstDue: '2026-01-10', months: 120, rate: 6, kind: 'equal' as const };
const EXTRA: Simulation = { amount: 500, monthly: true, effect: 'shorter', from: '2027-01-01' };

describe('saving instead of overpaying', () => {
  it('counts tax both ways', () => {
    expect(afterTax(5)).toBe(4.05);
    expect(needed(4.05)).toBe(5);
  });
  it('gives the interest saved when savings pay nothing', () => {
    for (const s of [
      EXTRA,
      { ...EXTRA, effect: 'lower' as const },
      { ...EXTRA, monthly: false, amount: 9_000 },
    ]) {
      const l = lines(LOAN, [], s, 0);
      expect(l.overpay.at(-1)).toBeCloseTo(simulate(LOAN, [], s).savedInterest, 2);
      expect(l.save.every((x) => x === 0)).toBe(true);
    }
  });
  it('starts with the first overpayment and shows both debts', () => {
    const l = lines(LOAN, [], EXTRA, 3);
    expect(l.dates[0]).toBe('2027-01-10');
    expect(l.dates).toHaveLength(108);
    expect(l.before[0]! - l.after[0]!).toBeCloseTo(500, 2);
    expect(l.after.at(-1)).toBe(0);
    expect(l.save[0]).toBe(0);
    expect(l.save[1]).toBeCloseTo((500 * 0.0243) / 12, 2);
  });
  it('makes both ways equal when savings pay after tax what the loan costs', () => {
    const l = lines(LOAN, [], EXTRA, needed(6));
    expect(Math.abs(l.overpay.at(-1)! - l.save.at(-1)!)).toBeLessThan(1);
    const better = lines(LOAN, [], EXTRA, 9);
    expect(better.save.at(-1)!).toBeGreaterThan(better.overpay.at(-1)!);
  });
  it('takes the fee of the bank off', () => {
    const free = lines(LOAN, [], EXTRA, 0).overpay.at(-1)!;
    const paid = lines(LOAN, [], EXTRA, 0, () => 1).overpay.at(-1)!;
    const count = schedule(LOAN).length - simulate(LOAN, [], EXTRA).fewerMonths - 12;
    // The last installment pays the rest, with nothing left to overpay.
    expect(free - paid).toBeCloseTo(count - 1, 0);
  });
});
