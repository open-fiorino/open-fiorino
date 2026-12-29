import { describe, expect, it } from 'vitest';
import {
  paysBills,
  goalWay,
  guessKind,
  jarStatus,
  monthsBetween,
  payFirst,
  shares,
  split,
  week52,
  weekAmount,
  WEEKS_TOTAL,
} from './engine.js';

describe('split', () => {
  it('adds needs, wants and saved up to the income to the grosz', () => {
    const s = split(
      7200.01,
      [
        { kind: 'need', spent: 412.3 },
        { kind: 'need', spent: 260.1 },
        { kind: 'want', spent: 64.07 },
        { kind: null, spent: 149.99 },
      ],
      { needs: 50, wants: 30 },
    );
    expect(s).toMatchObject({ needs: 672.4, wants: 214.06, saved: 6313.55 });
    expect(Math.round((s.needs + s.wants + s.saved) * 100)).toBe(720001);
    expect(s.plan).toEqual({ needs: 3600.01, wants: 2160, saved: 1440 });
    expect(Math.round((s.plan.needs + s.plan.wants + s.plan.saved) * 100)).toBe(720001);
  });

  it('adds small amounts in grosze and rounds half a grosz of the plan up', () => {
    expect(
      split(
        0.3,
        [
          { kind: 'need', spent: 0.1 },
          { kind: 'need', spent: 0.2 },
          { kind: null, spent: 0.05 },
        ],
        { needs: 50, wants: 30 },
      ),
    ).toEqual({
      income: 0.3,
      needs: 0.3,
      wants: 0.05,
      saved: -0.05,
      plan: { needs: 0.15, wants: 0.09, saved: 0.06 },
    });
    expect(split(0.05, [], { needs: 50, wants: 30 }).plan).toEqual({ needs: 0.03, wants: 0.02, saved: 0 });
  });

  it('is all zero without income or spending', () => {
    expect(split(0, [], { needs: 50, wants: 30 })).toEqual({
      income: 0,
      needs: 0,
      wants: 0,
      saved: 0,
      plan: { needs: 0, wants: 0, saved: 0 },
    });
  });

  it('saves a negative amount when spending is over the income', () => {
    expect(split(100, [{ kind: 'need', spent: 150 }], { needs: 70, wants: 20 }).saved).toBe(-50);
  });
});

describe('guessKind', () => {
  it('knows the usual needs and leaves the rest as wants', () => {
    expect(guessKind('Jedzenie i zakupy')).toBe('need');
    expect(guessKind('Czynsz')).toBe('need');
    expect(guessKind('Transport')).toBe('need');
    expect(guessKind('Restauracje')).toBe('want');
    expect(guessKind('Prezenty')).toBe('want');
  });
});

describe('shares', () => {
  it('gives six months up to the asked one and marks the one in progress', () => {
    const s = shares(
      [
        { month: '2026-12', income: 1000, expenses: 250 },
        { month: '2026-10', income: 2000, expenses: 2100 },
      ],
      '2026-12',
      '2026-12',
    );
    expect(s.map((m) => m.month)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
    expect(s[3]).toMatchObject({ saved: -100, share: -0.05, inProgress: false });
    expect(s[4].share).toBeNull();
    expect(s[5]).toMatchObject({ saved: 750, share: 0.75, inProgress: true });
  });
});

describe('shares across the year turn', () => {
  it('counts months back over January and keeps a negative share', () => {
    const rows = [
      { month: '2026-12', income: 0.3, expenses: 0.1 },
      { month: '2027-01', income: 100, expenses: 120 },
    ];
    expect(shares(rows, '2027-02', '2027-02', 3)).toEqual([
      { month: '2026-12', income: 0.3, saved: 0.2, share: 0.667, inProgress: false },
      { month: '2027-01', income: 100, saved: -20, share: -0.2, inProgress: false },
      { month: '2027-02', income: 0, saved: 0, share: null, inProgress: true },
    ]);
  });
});

describe('jarStatus', () => {
  const jar = {
    target: 8000,
    monthly: 800,
    start: '2026-09',
    due: '2027-06',
    initial: 0,
    saved: 2400,
  };

  it('counts months across years', () => {
    expect(monthsBetween('2026-12', '2027-06')).toBe(6);
    expect(monthsBetween('2027-01', '2026-12')).toBe(-1);
  });

  it('is late when the monthly amount does not reach the goal by the due month', () => {
    // December's 800 zł are already in the 2400.
    expect(jarStatus(jar, '2026-12')).toMatchObject({ left: 5600, finish: '2027-07', late: 1, needed: 940 });
    expect(jarStatus({ ...jar, saved: 3200 }, '2026-12')).toMatchObject({
      finish: '2027-06',
      late: 0,
      needed: null,
    });
  });
  it('has nothing to say of the pace without a goal, and no end without a monthly amount', () => {
    const none = { left: null, done: false, finish: null, late: 0, overdue: false, needed: null };
    expect(jarStatus({ ...jar, target: null }, '2026-12')).toEqual(none);
    expect(jarStatus({ ...jar, due: null }, '2026-12')).toMatchObject({
      finish: '2027-07',
      late: 0,
      needed: null,
    });
    expect(jarStatus({ ...jar, monthly: 0 }, '2026-12')).toMatchObject({
      finish: null,
      late: 1,
      needed: 940,
    });
  });
  it('is done at the target and overdue in the due month', () => {
    expect(jarStatus({ ...jar, saved: 8000 }, '2026-12')).toMatchObject({
      done: true,
      left: 0,
      finish: null,
    });
    expect(jarStatus(jar, '2027-06')).toMatchObject({ overdue: true, needed: null });
    expect(jarStatus({ ...jar, monthly: 0 }, '2027-08')).toMatchObject({ overdue: true, late: 2 });
  });
});

describe('52 weeks', () => {
  it('adds 10 zł a week up to 13 780 zł', () => {
    expect(weekAmount(1, false)).toBe(10);
    expect(weekAmount(52, false)).toBe(520);
    expect(weekAmount(1, true)).toBe(520);
    expect(WEEKS_TOTAL).toBe(13780);
  });

  it('knows the week of a day and what is done', () => {
    expect(week52('2027-01-04', false, [], '2027-01-03')).toMatchObject({ week: null, finished: false });
    expect(week52('2027-01-04', false, [1], '2027-01-11')).toMatchObject({
      week: 2,
      amount: 20,
      done: false,
      saved: 10,
    });
    expect(week52('2027-01-04', true, [2], '2027-01-12')).toMatchObject({ amount: 510, done: true });
    expect(week52('2026-01-05', false, [], '2027-01-04').finished).toBe(true);
  });

  it('turns the week at midnight across the clock-change days and the year end', () => {
    expect(week52('2026-03-23', false, [], '2026-03-29').week).toBe(1);
    expect(week52('2026-03-23', false, [], '2026-03-30').week).toBe(2);
    expect(week52('2026-10-19', false, [], '2026-10-25').week).toBe(1);
    expect(week52('2026-10-19', false, [], '2026-10-26').week).toBe(2);
    expect(week52('2026-01-05', false, [], '2027-01-03')).toMatchObject({
      week: 52,
      amount: 520,
      finished: false,
    });
  });
});

describe('payFirst', () => {
  it('asks for the share of the income from the payday, rounded down', () => {
    expect(payFirst(7200.05, 15, 10, '2026-12-09', null)).toMatchObject({ amount: 1080, due: false });
    expect(payFirst(7200, 20, 10, '2026-12-10', '2026-11')).toMatchObject({ due: true, done: false });
    expect(payFirst(7200, 20, 31, '2026-11-30', '2026-11')).toMatchObject({ due: true, done: true });
  });

  it('moves a payday past the month end to the last day of February', () => {
    expect(payFirst(0.05, 50, 31, '2027-02-28', null)).toEqual({
      income: 0.05,
      amount: 0.02,
      due: true,
      done: false,
    });
    expect(payFirst(0.05, 50, 31, '2028-02-28', null).due).toBe(false);
    expect(payFirst(0.05, 50, 30, '2028-02-29', '2028-02')).toMatchObject({ due: true, done: true });
    expect(payFirst(0, 20, 10, '2026-12-31', '2026-11')).toMatchObject({ amount: 0, done: false });
  });
});

describe('goalWay', () => {
  it('gives the share of the goal at every point and the month it was first reached', () => {
    const w = goalWay([0, 300_00, 700_00, 1000_00, 1200_00], 1000, '2026-01');
    expect(w.shares).toEqual([0, 0.3, 0.7, 1, 1.2]);
    expect(w.reached).toBe('2026-03');
  });

  it('counts a goal reached by the first amount in the month of the start', () => {
    expect(goalWay([1000_00], 1000, '2026-05').reached).toBe('2026-05');
  });

  it('has no month while the goal is not reached', () => {
    expect(goalWay([0, 100_00], 1000, '2026-01')).toEqual({ shares: [0, 0.1], reached: null });
  });
});

describe('paysBills', () => {
  it('shows payments with any budget, and without one only when ticked', () => {
    expect(paysBills({ budget: 'envelopes', bills: false })).toBe(true);
    expect(paysBills({ budget: '503020', bills: false })).toBe(true);
    expect(paysBills({ budget: 'none', bills: false })).toBe(false);
    expect(paysBills({ budget: 'none', bills: true })).toBe(true);
  });
});
