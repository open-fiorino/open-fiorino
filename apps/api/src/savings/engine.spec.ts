import { describe, expect, it } from 'vitest';
import {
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

describe('jarStatus', () => {
  const jar = {
    target: 8000,
    monthly: 800,
    start: '2026-09',
    due: '2027-06',
    initial: 0,
    saved: 2400,
    savedThisMonth: 0,
  };

  it('counts months across years', () => {
    expect(monthsBetween('2026-12', '2027-06')).toBe(6);
    expect(monthsBetween('2027-01', '2026-12')).toBe(-1);
  });

  it('is late when the monthly amount does not reach the goal by the due month', () => {
    const s = jarStatus(jar, '2026-12-15');
    expect(s.left).toBe(5600);
    expect(s.finish).toBe('2027-06');
    expect(s.late).toBe(0);
    const behind = jarStatus({ ...jar, saved: 1600 }, '2026-12-15');
    expect(behind.finish).toBe('2027-07');
    expect(behind.late).toBe(1);
    expect(behind.needed).toBe(920);
  });

  it('starts counting next month once this month is paid', () => {
    const s = jarStatus({ ...jar, saved: 3200, savedThisMonth: 800 }, '2026-12-20');
    expect(s.finish).toBe('2027-06');
    expect(s.late).toBe(0);
  });

  it('marks where the jar should be today on an even path to the due date', () => {
    expect(jarStatus(jar, '2026-09-30').shouldBe).toBe(800);
    expect(jarStatus(jar, '2027-06-30').shouldBe).toBe(8000);
    expect(jarStatus({ ...jar, initial: 2000 }, '2026-08-01').shouldBe).toBe(2000);
  });

  it('is done at the target and overdue after the due month', () => {
    expect(jarStatus({ ...jar, saved: 8000 }, '2026-12-01')).toMatchObject({ done: true, finish: null });
    const late = jarStatus(jar, '2027-08-01');
    expect(late.overdue).toBe(true);
    expect(late.needed).toBeNull();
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
});

describe('payFirst', () => {
  it('asks for the share of the income from the payday, rounded down', () => {
    expect(payFirst(7200.05, 15, 10, '2026-12-09', null)).toMatchObject({ amount: 1080, due: false });
    expect(payFirst(7200, 20, 10, '2026-12-10', '2026-11')).toMatchObject({ due: true, done: false });
    expect(payFirst(7200, 20, 31, '2026-11-30', '2026-11')).toMatchObject({ due: true, done: true });
  });
});
