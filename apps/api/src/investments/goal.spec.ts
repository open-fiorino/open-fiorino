import { describe, expect, it } from 'vitest';
import { type Goal, neededMonthly, outlook, paceOf, worthAfter } from './goal.js';

const TODAY = '2026-12-24';
const goal = (g: Partial<Goal> = {}): Goal => ({
  amount: 12_000,
  month: '2027-12',
  monthly: null,
  yearly: 0,
  ...g,
});

describe('an investment goal', () => {
  it('is on time when the pace gets there in the chosen month or sooner', () => {
    expect(outlook(0, 1000, goal(), TODAY)).toEqual({ status: 'onTime', reached: '2027-12', needed: null });
    expect(outlook(6000, 1000, goal(), TODAY)).toMatchObject({ status: 'onTime', reached: '2027-06' });
  });

  it('is late by one grosz, and says what would be enough', () => {
    expect(outlook(0, 999.99, goal(), TODAY)).toEqual({ status: 'late', reached: '2028-01', needed: 1000 });
  });

  it('is reached at the very amount, whatever the month', () => {
    const reached = { status: 'reached', reached: null, needed: null };
    expect(outlook(12_000, null, goal(), TODAY)).toEqual(reached);
    expect(outlook(11_999.99, 0, goal(), TODAY).status).toBe('late');
    expect(outlook(12_000, 0, goal({ month: '2026-01' }), TODAY)).toEqual(reached);
  });

  it('knows a month that has passed and the last one, when nothing can be spread any more', () => {
    expect(outlook(6000, 1000, goal({ month: '2026-11' }), TODAY)).toEqual({
      status: 'passed',
      reached: '2027-06',
      needed: null,
    });
    expect(outlook(6000, 1000, goal({ month: '2026-12' }), TODAY)).toMatchObject({
      status: 'late',
      needed: null,
    });
  });

  it('without a known pace says only what is needed; a typed amount wins over the pace', () => {
    expect(outlook(0, null, goal(), TODAY)).toEqual({ status: 'unknown', reached: null, needed: 1000 });
    expect(outlook(0, 10, goal({ monthly: 2000 }), TODAY).reached).toBe('2027-06');
    expect(outlook(0, null, goal({ monthly: 0 }), TODAY)).toMatchObject({ status: 'late', reached: null });
  });

  it('is never reached while more goes out than in', () => {
    expect(outlook(5000, -100, goal(), TODAY)).toMatchObject({ status: 'late', reached: null });
  });

  it('counts the yearly return month by month: twelve months give the year', () => {
    expect(worthAfter(1000, 0, 8, 12)).toBeCloseTo(1080, 8);
    // 100 zł at the end of 12 months at 12% a year: 100 × 0.12 ÷ 0.0094888.
    expect(worthAfter(0, 100, 12, 12)).toBeCloseTo(1264.65, 1);
    expect(outlook(11_200, 0, goal({ yearly: 8 }), TODAY)).toMatchObject({ status: 'onTime' });
    expect(outlook(11_200, 0, goal(), TODAY)).toMatchObject({ status: 'late' });
  });

  it('putting in what is needed reaches the goal in the chosen month, a grosz less does not', () => {
    for (const yearly of [0, 0.5, 4, 7.25, 30])
      for (const [value, amount, month] of [
        [0, 100_000, '2036-12'],
        [12_345.67, 50_000, '2028-03'],
        [900, 1000, '2027-01'],
      ] as const) {
        const left = (Number(month.slice(0, 4)) - 2026) * 12 + Number(month.slice(5)) - 12;
        const monthly = neededMonthly(value, amount, yearly, left);
        const g = goal({ amount, month, yearly });
        if (monthly) {
          expect(outlook(value, monthly, g, TODAY), `${yearly}% ${month}`).toMatchObject({ reached: month });
          expect(outlook(value, monthly - 0.01, g, TODAY).status).toBe('late');
        }
      }
  });
});

describe('the pace of payments', () => {
  const flows = [
    { date: '2025-12-24', amount: 9999 },
    { date: '2025-12-25', amount: 1200 },
    { date: '2026-06-01', amount: 1800 },
    { date: '2026-07-01', amount: -600 },
    { date: '2026-12-24', amount: 1200 },
  ];
  it('is the average of the last twelve months, less what was taken out', () => {
    expect(paceOf(flows, '2020-01-01', TODAY)).toEqual({ monthly: 300, months: 12 });
  });
  it('of a shorter history counts only its months, at least one', () => {
    const young = [{ date: '2026-12-20', amount: 500 }];
    expect(paceOf(young, '2026-12-20', TODAY)).toEqual({ monthly: 500, months: 1 });
    expect(paceOf([{ date: '2026-06-24', amount: 600 }], '2026-06-24', TODAY).months).toBe(6);
  });
  it('is zero after a year without payments', () => {
    expect(paceOf([], '2020-01-01', TODAY).monthly).toBe(0);
  });
});
