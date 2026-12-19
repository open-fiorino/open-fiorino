import { describe, expect, it } from 'vitest';
import { lastDays, oldStatements, pace, savings } from './engine.js';

describe('pace', () => {
  it('splits what is left over the days ahead, today included', () => {
    const p = pace(3100, 1000, '2026-12-01', '2026-12-01', '2026-12-31');
    expect(p).toMatchObject({ left: 2100, daysLeft: 31, spentShare: 1000 / 3100, state: 'fast' });
    expect(p.perDay).toBe(67.74);
    expect(p.timeShare).toBeCloseTo(1 / 31);
  });

  it('is fine while spending keeps up with time', () => {
    const p = pace(3100, 1800, '2026-12-19', '2026-12-01', '2026-12-31');
    expect(p.state).toBe('ok');
    expect(p.daysLeft).toBe(13);
    expect(p.timeShare).toBeCloseTo(19 / 31);
  });

  it('allows a small lead before calling it too fast', () => {
    expect(pace(1000, 549, '2026-11-15', '2026-11-01', '2026-11-30').state).toBe('ok');
    expect(pace(1000, 551, '2026-11-15', '2026-11-01', '2026-11-30').state).toBe('fast');
  });

  it('says over and leaves nothing per day once the plan is gone', () => {
    const p = pace(500, 620.5, '2026-12-10', '2026-12-01', '2026-12-31');
    expect(p).toMatchObject({ left: -120.5, perDay: 0, state: 'over' });
  });

  it('has no share without a plan', () => {
    expect(pace(0, 0, '2026-12-10', '2026-12-01', '2026-12-31')).toMatchObject({
      spentShare: null,
      state: 'ok',
      perDay: 0,
    });
  });

  it('keeps the last day of a month as one day left', () => {
    const p = pace(100, 0, '2028-02-29', '2028-02-01', '2028-02-29');
    expect(p).toMatchObject({ daysLeft: 1, perDay: 100, timeShare: 1 });
  });
});

describe('savings', () => {
  it('adds zloty balances and investments in grosze', () => {
    const s = savings(
      [
        { balance: 0.1, rate: 1 },
        { balance: 0.2, rate: 1 },
        { balance: -50, rate: 1 },
        { balance: 100, rate: 4.25 },
        { balance: 100, rate: null },
        { balance: null, rate: 1 },
      ],
      1000.05,
    );
    expect(s).toEqual({ total: 1375.35, bank: 375.3, investments: 1000.05, skipped: 2 });
  });
});

describe('oldStatements', () => {
  it('lists accounts not refreshed for more than 30 days, oldest first', () => {
    const old = oldStatements(
      [
        { name: 'A', lastDate: '2026-11-22' },
        { name: 'B', lastDate: '2026-11-21' },
        { name: 'C', lastDate: '2026-08-01' },
      ],
      '2026-12-22',
    );
    expect(old).toEqual([
      { name: 'C', lastDate: '2026-08-01', days: 143 },
      { name: 'B', lastDate: '2026-11-21', days: 31 },
    ]);
  });
});

describe('lastDays', () => {
  it('keeps one year back from the day', () => {
    const dates = ['2025-01-01', '2025-12-21', '2025-12-22', '2026-12-22'];
    expect(lastDays(dates, [1, 2, 3, 4], '2026-12-22')).toEqual({
      dates: ['2025-12-22', '2026-12-22'],
      values: [3, 4],
    });
  });

  it('is empty when everything is older', () => {
    expect(lastDays(['2020-01-01'], [1], '2026-12-22')).toEqual({ dates: [], values: [] });
  });
});
