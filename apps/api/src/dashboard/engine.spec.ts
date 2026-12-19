import { describe, expect, it } from 'vitest';
import { lastDays, pace, savings } from './engine.js';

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

  it('counts the clock-change days of Warsaw as whole days', () => {
    const spring = pace(1000, 900, '2026-03-29', '2026-03-01', '2026-03-31');
    expect(spring).toMatchObject({ left: 100, daysLeft: 3, perDay: 33.33, state: 'ok' });
    expect(spring.timeShare).toBeCloseTo(29 / 31);
    const autumn = pace(700.07, 0, '2026-10-25', '2026-10-01', '2026-10-31');
    expect(autumn).toMatchObject({ daysLeft: 7, perDay: 100.01, spentShare: 0, state: 'ok' });
  });

  it('rounds the daily amount down to the grosz', () => {
    expect(pace(0.05, 0, '2026-12-30', '2026-12-01', '2026-12-31').perDay).toBe(0.02);
    expect(pace(0.1 + 0.2, 0.3, '2026-12-31', '2026-12-01', '2026-12-31')).toMatchObject({
      left: 0,
      perDay: 0,
      state: 'ok',
    });
  });

  it('keeps the shares within the month for a day outside it', () => {
    expect(pace(100, 0, '2026-11-30', '2026-12-01', '2026-12-31')).toMatchObject({
      daysLeft: 31,
      timeShare: 0,
      perDay: 3.22,
    });
    expect(pace(100, 50, '2027-01-01', '2026-12-01', '2026-12-31')).toMatchObject({
      left: 50,
      daysLeft: 0,
      timeShare: 1,
      perDay: 0,
      state: 'ok',
    });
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

  it('is zero without accounts', () => {
    expect(savings([], 0)).toEqual({ total: 0, bank: 0, investments: 0, skipped: 0 });
  });

  it('gives investments to the grosz like the bank and the total', () => {
    const s = savings(
      [
        { balance: 0.01, rate: 4.5 },
        { balance: 0.1, rate: 1 },
        { balance: 0.2, rate: 1 },
      ],
      0.1 + 0.2,
    );
    expect(s).toEqual({ total: 0.65, bank: 0.35, investments: 0.3, skipped: 0 });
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

  it('reaches back a year from Feb 29 and across the year turn', () => {
    expect(lastDays(['2027-02-28', '2027-03-01', '2028-02-29'], [1, 2, 3], '2028-02-29')).toEqual({
      dates: ['2027-03-01', '2028-02-29'],
      values: [2, 3],
    });
    expect(lastDays(['2025-12-30', '2025-12-31', '2026-01-01'], [1, 2, 3], '2026-12-31')).toEqual({
      dates: ['2025-12-31', '2026-01-01'],
      values: [2, 3],
    });
    expect(lastDays([], [], '2027-01-01')).toEqual({ dates: [], values: [] });
  });

  it('is empty when everything is older', () => {
    expect(lastDays(['2020-01-01'], [1], '2026-12-22')).toEqual({ dates: [], values: [] });
  });
});
