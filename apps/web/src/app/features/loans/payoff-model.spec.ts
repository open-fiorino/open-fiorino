import { describe, expect, it } from 'vitest';
import { span } from '../../ui';
import { ending, gain, lines, type Plan } from './payoff-model';

const plan = (totals: number[], o: Partial<Plan> = {}): Plan => ({
  end: '2027-02',
  months: totals.length,
  interest: 100,
  fees: 0,
  balance: totals.map((total, i) => ({ month: `2027-0${i + 1}`, total })),
  loans: [],
  ...o,
});

describe('payoff plan', () => {
  it('counts the fees against the interest saved', () => {
    expect(gain(plan([3, 2, 0]), plan([2, 0], { interest: 60.1, fees: 10 }))).toEqual({
      months: 1,
      saved: 29.9,
    });
  });
  it('puts both lines on the longer one', () => {
    const expected = { dates: ['2027-01-01', '2027-02-01', '2027-03-01'], now: [3, 2, 0], plan: [2, 0, 0] };
    expect(lines(plan([3, 2, 0]), plan([2, 0]))).toEqual(expected);
    expect(lines(plan([2, 0]), plan([3, 2, 0]))).toEqual({ ...expected, now: [2, 0, 0], plan: [3, 2, 0] });
  });
  it('says how long', () => {
    expect(span(27)).toBe('2 lata i 3 miesiące');
    expect(span(12)).toBe('1 rok');
    expect(span(0)).toBe('0 miesięcy');
    expect(ending(plan([0]))).toBe('luty 2027');
    expect(ending(plan([], { end: null }))).toBe('');
  });
});
