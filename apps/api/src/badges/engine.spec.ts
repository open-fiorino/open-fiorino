import { addMonths } from '../common/dates.js';
import { describe, expect, it } from 'vitest';
import { MOMENT_IDS, MOMENTS, RULE_IDS, STREAK_IDS } from './catalogue.js';
import { crestLevel, levels, streakOf } from './engine.js';
import { inARow, monthsBetween } from './months.js';

describe('the crest', () => {
  it('starts at 1 with no rule met and ends at 6 with all five', () => {
    expect(crestLevel(0)).toBe(1);
    expect(crestLevel(RULE_IDS.length)).toBe(6);
  });

  it('keeps every moment about money and loans private', () => {
    const money = ['fullIke', 'fullIkze', 'doubled', 'tenTimes', 'greenYear', 'beatInflation', 'million'];
    for (const id of MOMENT_IDS.filter((x) => money.includes(x) || MOMENTS[x].pillar === 'loans'))
      expect(MOMENTS[id].private, id).toBe(true);
  });

  it('keeps only the levels that were reached', () => {
    expect(levels('withinPlan', ['2026-01-31', null, undefined])).toEqual([
      { badge: 'withinPlan', level: 1, on: '2026-01-31' },
    ]);
  });
});

describe('streaks', () => {
  it('has the city, the orchard and the bridge', () => {
    expect(STREAK_IDS).toEqual(['city', 'orchard', 'bridge']);
  });

  it('leaves an empty place for a missed month and starts nothing anew', () => {
    expect(streakOf(['2026-01', '2026-02', '2026-04'], '2026-05')).toEqual({
      from: '2026-01',
      count: 4,
      missed: [2],
      done: 3,
    });
  });

  it('counts a month once, however many times it is given', () => {
    expect(streakOf(['2026-01', '2026-01', '2026-01'], '2026-02').done).toBe(1);
  });

  it('never takes the present month for a gap, nor counts it before it ends', () => {
    expect(streakOf(['2026-01'], '2026-02')).toMatchObject({ count: 1, missed: [] });
    expect(streakOf(['2026-01', '2026-02'], '2026-02')).toMatchObject({ count: 1, missed: [] });
    expect(streakOf(['2026-02'], '2026-02')).toMatchObject({ from: null, count: 0 });
  });

  it('goes over the turn of a year, and a late file fills the gap', () => {
    expect(streakOf(['2025-11', '2026-01'], '2026-02')).toMatchObject({ count: 3, missed: [1] });
    expect(streakOf(['2025-11', '2025-12', '2026-01'], '2026-02')).toMatchObject({ count: 3, missed: [] });
    expect(streakOf([], '2026-02')).toEqual({ from: null, count: 0, missed: [], done: 0 });
  });
});

describe('months', () => {
  it('counts years from a leap day', () => {
    expect(addMonths('2024-02-29', 12)).toBe('2025-02-28');
    expect(addMonths('2024-02-29', 48)).toBe('2028-02-29');
    expect(monthsBetween('2025-11', '2026-02')).toEqual(['2025-11', '2025-12', '2026-01', '2026-02']);
  });

  it('needs months one after another', () => {
    expect(inARow(['2026-01', '2026-02', '2026-04', '2026-05'], 3, () => true)).toBeNull();
    expect(inARow(['2025-12', '2026-01', '2026-02'], 3, () => true)).toBe('2026-02');
    expect(inARow(['2026-01', '2026-02', '2026-03'], 2, (m) => m !== '2026-02')).toBeNull();
  });
});
