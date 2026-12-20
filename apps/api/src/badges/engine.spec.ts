import { addMonths } from '../common/dates.js';
import { describe, expect, it } from 'vitest';
import { BADGE_IDS, BADGES, CREST, STREAK_IDS } from './catalogue.js';
import { crestOf, levels, pointsOf, streakOf, total } from './engine.js';
import { inARow, monthsBetween } from './months.js';

describe('points and the crest', () => {
  it('gives no points for profit, sums of money and frequent trading', () => {
    const free = BADGE_IDS.filter((id) => BADGES[id].points.every((p) => p === 0));
    expect(free.sort()).toEqual(
      [
        'aboveDebts',
        'backFromBottom',
        'beatInflation',
        'boughtTheDip',
        'doubled',
        'fridayThirteenth',
        'greenStreak',
        'greenYear',
        'hotMonth',
        'hundredThousand',
        'million',
        'newPeak',
        'rocketMonth',
        'sellOff',
        'setAside',
        'tenThousand',
        'tenTimes',
        'yearOfFreedom',
      ].sort(),
    );
    expect(pointsOf('cushion', 3)).toBe(100);
    expect(pointsOf('cushion', 4)).toBe(0);
  });

  it('keeps every badge about money, loans and kinds of accounts private', () => {
    for (const id of BADGE_IDS.filter((x) =>
      ['future', 'results', 'debts', 'wealth'].includes(BADGES[x].section),
    ))
      expect(BADGES[id].private, id).toBe(true);
  });

  it('moves to the next level at its first point and never past the last one', () => {
    expect(crestOf(0)).toEqual({ level: 1, from: 0, next: 100 });
    expect(crestOf(99).level).toBe(1);
    expect(crestOf(100)).toEqual({ level: 2, from: 100, next: 300 });
    CREST.forEach((min, i) => expect(crestOf(min).level).toBe(i + 1));
    expect(crestOf(1_000_000)).toEqual({ level: 6, from: 2200, next: null });
  });

  it('adds badges level by level and five points a month of a streak', () => {
    expect(total([], 0)).toBe(0);
    expect(
      total(
        [
          { badge: 'cushion', level: 1 },
          { badge: 'cushion', level: 2 },
          { badge: 'million', level: 1 },
        ],
        3,
      ),
    ).toBe(25 + 50 + 0 + 15);
  });

  it('awards only the levels that were reached', () => {
    expect(levels('cushion', ['2026-01-31', null, undefined])).toEqual([
      { badge: 'cushion', level: 1, on: '2026-01-31' },
    ]);
  });
});

describe('streaks', () => {
  it('has four by default and four to switch on', () => {
    expect(STREAK_IDS).toHaveLength(8);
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
