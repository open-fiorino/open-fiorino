import { describe, expect, it } from 'vitest';
import { schedule } from '../loans/engine.js';
import {
  balanceAt,
  type BankHistory,
  categories,
  checkpoints,
  flow,
  investAt,
  knownSince,
  loanYears,
  netWorth,
} from './engine.js';

const account = (over: Partial<BankHistory> = {}): BankHistory => ({
  id: 1,
  name: 'Konto',
  balance: 5000,
  balanceDate: '2026-06-30',
  days: [
    { date: '2025-12-15', amount: 1000 },
    { date: '2026-02-10', amount: 3000 },
    { date: '2026-05-05', amount: -500 },
    { date: '2026-07-01', amount: 200 },
  ],
  ...over,
});

describe('checkpoints', () => {
  it('starts at the end of the previous year and stops at the last day', () => {
    expect(checkpoints(2026, '2026-03-12')).toEqual(['2025-12-31', '2026-01-31', '2026-02-28', '2026-03-12']);
    expect(checkpoints(2025, '2025-12-31')).toHaveLength(13);
    expect(checkpoints(2024, '2024-12-31')[2]).toBe('2024-02-29');
  });
});

describe('balanceAt', () => {
  it('walks back and forward from the known balance', () => {
    const a = account();
    expect(balanceAt(a, '2026-06-30')).toBe(5000);
    expect(balanceAt(a, '2026-05-04')).toBe(5500);
    expect(balanceAt(a, '2026-01-31')).toBe(2500);
    expect(balanceAt(a, '2025-12-14')).toBe(1500);
    expect(balanceAt(a, '2026-07-02')).toBe(5200);
  });
});

describe('knownSince', () => {
  it('knows the balance from the day before the oldest transaction', () => {
    expect(knownSince(account())).toBe('2025-12-14');
  });

  it('knows every day of an account that walks back to zero', () => {
    expect(knownSince(account({ balance: 3500 }))).toBeNull();
  });

  it('knows only the balance day of an account without transactions', () => {
    expect(knownSince(account({ days: [] }))).toBe('2026-06-30');
  });
});

describe('investAt', () => {
  const points = [
    { date: '2026-01-05', value: 1000, pnl: 0 },
    { date: '2026-03-31', value: 1200, pnl: 200 },
  ];
  it('takes the last point on or before the day, zero before the first', () => {
    expect(investAt(points, '2026-01-04')).toEqual({ value: 0, pnl: 0 });
    expect(investAt(points, '2026-03-30')).toMatchObject({ value: 1000 });
    expect(investAt(points, '2026-12-31')).toMatchObject({ value: 1200, pnl: 200 });
  });
});

describe('netWorth', () => {
  const invest = [
    { date: '2026-01-10', value: 1000.01, pnl: 0 },
    { date: '2026-04-15', value: 1100.33, pnl: 100.32 },
    { date: '2026-08-20', value: 2050.1, pnl: 49.99 },
  ];

  it('splits the growth into saved and gains that add up to the grosz', () => {
    const n = netWorth(2026, '2026-12-31', [account()], invest);
    expect(n.start).toBe('2025-12-31');
    expect(n.missing).toEqual([]);
    expect(n.points[0]).toEqual({ date: '2025-12-31', bank: 2500, investments: 0, total: 2500 });
    expect(n.change).toBe(4750.1);
    expect(n.gains).toBe(49.99);
    expect(Math.round((n.saved! + n.gains!) * 100)).toBe(Math.round(n.change! * 100));
    expect(n.quarters.map((q) => q.date)).toEqual([
      '2025-12-31',
      '2026-03-31',
      '2026-06-30',
      '2026-09-30',
      '2026-12-31',
    ]);
    const sum = (f: (q: (typeof n.quarters)[number]) => number | null) =>
      Math.round(n.quarters.reduce((s, q) => s + (f(q) ?? 0) * 100, 0));
    expect(sum((q) => q.change)).toBe(Math.round(n.change! * 100));
    expect(sum((q) => q.saved)).toBe(Math.round(n.saved! * 100));
    expect(sum((q) => q.gains)).toBe(Math.round(n.gains! * 100));
    for (const q of n.quarters.slice(1)) {
      expect(Math.round((q.saved! + q.gains!) * 100)).toBe(Math.round(q.change! * 100));
    }
  });

  it('says which account starts late and counts from the first known month, not from zero', () => {
    const late = account({ id: 2, name: 'Oszczędności', days: [{ date: '2026-03-14', amount: 100 }] });
    const n = netWorth(2026, '2026-12-31', [account(), late], invest);
    expect(n.missing).toEqual([{ name: 'Oszczędności', since: '2026-03-13' }]);
    expect(n.points.slice(0, 3).map((p) => p.total)).toEqual([null, null, null]);
    expect(n.start).toBe('2026-03-31');
    expect(n.quarters[0]).toMatchObject({ date: '2026-03-31', change: null });
    expect(n.quarters[0].total).toBe(5500 + 5000 + 1000.01);
  });

  it('stops at the last day of a year still going on', () => {
    const n = netWorth(2026, '2026-12-19', [account()], invest);
    expect(n.points.at(-1)!.date).toBe('2026-12-19');
    expect(n.quarters.at(-1)!.date).toBe('2026-12-19');
  });

  it('counts an account in another currency at the NBP rate of each month end', () => {
    const dates = checkpoints(2026, '2026-12-31');
    const euro = account({
      id: 3,
      name: 'Konto EUR',
      balance: 1000,
      days: [{ date: '2025-11-02', amount: 1000 }],
      rates: Object.fromEntries(dates.map((d, i) => [d, i === 0 ? 4.2 : 4.3])),
    });
    const n = netWorth(2026, '2026-12-31', [account(), euro], []);
    expect(n.missing).toEqual([]);
    expect(n.points.slice(0, 2).map((p) => p.bank)).toEqual([2500 + 4200, 2500 + 4300]);
  });

  it('counts a foreign account only from the first month end with an NBP rate', () => {
    const dates = checkpoints(2026, '2026-12-31');
    const euro = account({
      id: 3,
      name: 'Konto EUR',
      balance: 1000,
      days: [{ date: '2025-11-02', amount: 1000 }],
      rates: Object.fromEntries(dates.map((d) => [d, d < '2026-02-28' ? null : 4.25])),
    });
    const n = netWorth(2026, '2026-12-31', [account(), euro], []);
    expect(n.missing).toEqual([{ name: 'Konto EUR', since: '2026-02-28' }]);
    expect(n.points.slice(0, 3).map((p) => p.total)).toEqual([null, null, 5500 + 4250]);
    expect(n.start).toBe('2026-02-28');
  });

  it('has no growth when no day has every balance', () => {
    const n = netWorth(2026, '2026-12-31', [account({ days: [], balanceDate: '2027-01-05' })], []);
    expect(n).toMatchObject({ start: null, change: null, saved: null, gains: null, quarters: [] });
  });
});

describe('flow', () => {
  const sums = [
    { month: '2026-01', income: 10000, expenses: 8000 },
    { month: '2026-02', income: 10000, expenses: 9500.5 },
    { month: '2026-03', income: 12000, expenses: 7000 },
    { month: '2026-04', income: 4000, expenses: 1000 },
  ];

  it('saves income minus spending and averages finished months only', () => {
    const f = flow(2026, '2026-04-10', '2025-06-01', sums);
    expect(f.months.map((m) => m.saved)).toEqual([2000, 499.5, 5000, 3000]);
    expect(f.months[3]).toMatchObject({ inProgress: true, complete: false });
    expect(f.months[0].share).toBe(0.2);
    expect(f.total).toMatchObject({ income: 36000, expenses: 25500.5, saved: 10499.5 });
    expect(f.average).toMatchObject({ months: 3, from: '2026-01', to: '2026-03', expenses: 8166.83 });
    expect(f.best).toMatchObject({ month: '2026-03', saved: 5000 });
    expect(f.costliest).toMatchObject({ month: '2026-02', expenses: 9500.5 });
  });

  it('says nothing about months before the first statement instead of showing zero', () => {
    const f = flow(2026, '2026-04-10', '2026-02-14', sums);
    expect(f.months[0]).toMatchObject({ income: null, expenses: null, saved: null, complete: false });
    expect(f.months[1]).toMatchObject({ income: 10000, complete: false });
    expect(f.average).toMatchObject({ months: 1, from: '2026-03' });
  });

  it('has nothing without statements', () => {
    const f = flow(2026, '2026-12-31', null, []);
    expect(f.months.every((m) => m.income === null)).toBe(true);
    expect(f).toMatchObject({ average: null, best: null, costliest: null });
  });
});

describe('categories', () => {
  const rows = [
    { categoryId: 1, name: 'Jedzenie', month: '2026-01', expenses: 1000 },
    { categoryId: 1, name: 'Jedzenie', month: '2026-02', expenses: 1200 },
    { categoryId: 1, name: 'Jedzenie', month: '2026-03', expenses: 300 },
    { categoryId: 1, name: 'Jedzenie', month: '2025-01', expenses: 800 },
    { categoryId: 1, name: 'Jedzenie', month: '2025-02', expenses: 1000 },
    { categoryId: 1, name: 'Jedzenie', month: '2025-03', expenses: 5000 },
    { categoryId: null, name: 'Bez kategorii', month: '2026-02', expenses: 50 },
  ];

  it('compares the same finished months of both years', () => {
    const c = categories(2026, '2026-03-12', '2024-11-01', rows);
    expect(c.months).toEqual(['2026-01', '2026-02']);
    expect(c.earlier).toEqual(['2025-01', '2025-02']);
    expect(c.current).toBe('2026-03');
    expect(c.rows[0]).toMatchObject({ name: 'Jedzenie', average: 1100, previous: 900, current: 300 });
    expect(c.rows[0].change).toBeCloseTo(0.2222, 4);
    expect(c.rows[1]).toMatchObject({ id: null, average: 25, previous: 0, change: null });
    expect(c.total).toMatchObject({ average: 1125, previous: 900, current: 300 });
  });

  it('does not compare with a year the statements do not fully cover', () => {
    const c = categories(2026, '2026-03-12', '2025-02-01', rows);
    expect(c.earlier).toEqual([]);
    expect(c.rows[0]).toMatchObject({ average: 1100, previous: null, change: null });
  });
});

describe('loanYears', () => {
  const terms = { amount: 120000, firstDue: '2025-10-10', months: 120, rate: 6, kind: 'equal' as const };
  const rows = schedule(terms, [
    { type: 'overpayment', date: '2026-03-01', amount: 5000, effect: 'shorter' },
  ]);

  it('sums installments paid by the day per year', () => {
    const l = loanYears([{ id: 1, name: 'Hipoteka', amount: 120000, rows }], '2026-04-15');
    expect(l.years.map((y) => [y.year, y.count])).toEqual([
      [2025, 3],
      [2026, 4],
    ]);
    const y = l.years[1];
    expect(y.overpayment).toBe(5000);
    expect(Math.round((y.interest + y.principal) * 100)).toBe(Math.round(y.paid * 100));
    expect(l.total.count).toBe(7);
    expect(l.loans[0]).toMatchObject({ paidCount: 7, balance: rows[6].balance });
  });

  it('has a loan not yet started at its full amount', () => {
    const l = loanYears([{ id: 1, name: 'Hipoteka', amount: 120000, rows }], '2025-01-01');
    expect(l.years).toEqual([]);
    expect(l.loans[0]).toMatchObject({ balance: 120000, paidCount: 0 });
  });
});
