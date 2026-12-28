import { describe, expect, it } from 'vitest';
import { type LoanEvent, type LoanTerms, owedOn, schedule } from '../loans/engine.js';
import {
  balanceAt,
  type BankHistory,
  categories,
  checkpoints,
  flow,
  flowOver,
  lastYear,
  investAt,
  knownSince,
  loanYears,
  netWorth,
} from './engine.js';

/** A loan as the service gives it. */
function loanOf(terms: LoanTerms, events: LoanEvent[] = [], id = 1, name = 'Hipoteka') {
  const rows = schedule(terms, events);
  const overpaid = events.flatMap((e) => (e.type === 'overpayment' ? [e] : []));
  return { id, name, rows, owed: (day: string) => owedOn(terms, rows, overpaid, day) };
}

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
    expect(n.points[0]).toEqual({
      date: '2025-12-31',
      bank: 2500,
      deposits: 0,
      investments: 0,
      total: 2500,
      things: 0,
      debt: 0,
      net: 2500,
    });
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

  it('takes 12 months up to the asked day, over the turn of the year', () => {
    const keys = lastYear('2026-03-10');
    expect([keys[0], keys[9], keys[11], keys.length]).toEqual(['2025-04', '2026-01', '2026-03', 12]);
    expect(lastYear('2026-12-31')[0]).toBe('2026-01');
    const f = flowOver(keys, '2026-03-10', '2026-01-01', sums);
    expect(f.months[8]).toMatchObject({ month: '2025-12', income: null });
    expect(f.months[11]).toMatchObject({ month: '2026-03', saved: 5000, inProgress: true });
    expect(f.average).toMatchObject({ months: 2, from: '2026-01', to: '2026-02' });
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
  const loan = loanOf(terms, [{ type: 'overpayment', date: '2026-03-01', amount: 5000, effect: 'shorter' }]);
  const { rows } = loan;

  it('sums installments paid by the day per year', () => {
    const l = loanYears([loan], '2026-04-15');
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

  it('owes nothing before the loan and all of it before the first installment', () => {
    expect(loanYears([loan], '2025-01-01').years).toEqual([]);
    expect(loanYears([loan], '2025-01-01').loans[0]).toMatchObject({ balance: 0, paidCount: 0 });
    expect(loanYears([loan], '2025-09-10').loans[0]).toMatchObject({ balance: 120000, paidCount: 0 });
  });
});

describe('calendar edges', () => {
  it('checkpoints know Feb 29 in 2028 and a year that has just turned', () => {
    expect(checkpoints(2028, '2028-03-01')).toEqual(['2027-12-31', '2028-01-31', '2028-02-29', '2028-03-01']);
    expect(checkpoints(2027, '2027-01-01')).toEqual(['2026-12-31', '2027-01-01']);
    expect(checkpoints(2027, '2027-01-31')).toEqual(['2026-12-31', '2027-01-31']);
  });

  it.each([
    ['2026-01-01', '2025-12-31'],
    ['2026-03-30', '2026-03-29'],
    ['2026-10-26', '2026-10-25'],
    ['2028-03-01', '2028-02-29'],
  ])('a first transaction on %s makes the balance known from %s', (date, since) => {
    expect(knownSince(account({ balanceDate: '2028-06-30', days: [{ date, amount: 100 }] }))).toBe(since);
  });

  it('a balance read before the first transaction is known from its own day', () => {
    const a = account({ balanceDate: '2026-01-31', days: [{ date: '2026-02-10', amount: 3000 }] });
    expect(knownSince(a)).toBe('2026-01-31');
    expect(balanceAt(a, '2026-02-10')).toBe(8000);
    expect(balanceAt(a, '2025-12-31')).toBe(5000);
  });

  it('adds many grosze without float drift', () => {
    const days = Array.from({ length: 300 }, (_, i) => ({ date: addDay(i), amount: 0.1 }));
    const a = account({
      balance: 0.3,
      balanceDate: '2025-12-31',
      days: [{ date: '2025-12-30', amount: 0.2 }, ...days],
    });
    expect(balanceAt(a, '2026-12-31')).toBe(30.3);
    expect(balanceAt(a, '2025-12-29')).toBe(0.1);
  });
});

const addDay = (i: number) => new Date(Date.UTC(2026, 0, 1 + i)).toISOString().slice(0, 10);

describe('netWorth with foreign accounts', () => {
  it('a foreign account with a rate from January but a later first transaction counts from that transaction', () => {
    const dates = checkpoints(2026, '2026-12-31');
    const euro = account({
      id: 3,
      name: 'Konto EUR',
      balance: 1000,
      days: [{ date: '2026-03-14', amount: 100 }],
      rates: Object.fromEntries(dates.map((d, i) => [d, i === 0 ? null : 4])),
    });
    const n = netWorth(2026, '2026-12-31', [euro], []);
    expect(n.missing).toEqual([{ name: 'Konto EUR', since: '2026-03-13' }]);
    expect(n.start).toBe('2026-03-31');
    expect(n.points[3]).toMatchObject({ date: '2026-03-31', bank: 4000, investments: 0, total: 4000 });
    expect(n.change).toBe(0);
  });

  it('a foreign account never rated leaves every total unknown', () => {
    const dates = checkpoints(2026, '2026-12-31');
    const euro = account({
      id: 3,
      name: 'Konto EUR',
      rates: Object.fromEntries(dates.map((d) => [d, null])),
    });
    const n = netWorth(2026, '2026-12-31', [euro], []);
    expect(n.points.every((p) => p.total === null && p.bank === null)).toBe(true);
    expect(n).toMatchObject({ start: null, change: null, quarters: [] });
  });

  it('nothing at all is zero, known from the start', () => {
    const n = netWorth(2026, '2026-12-31', [], []);
    expect(n).toMatchObject({ start: '2025-12-31', missing: [], change: 0, saved: 0, gains: 0 });
    expect(n.quarters).toHaveLength(5);
  });
});

describe('flow of a finished year', () => {
  it('counts all twelve months, empty ones as zero, and rounds the average half up', () => {
    const f = flow(2025, '2026-03-01', '2024-01-01', [
      { month: '2025-01', income: 0.1, expenses: 0.2 },
      { month: '2025-02', income: 0.2, expenses: 0.1 },
    ]);
    expect(f.months).toHaveLength(12);
    expect(f.months.every((m) => m.complete && !m.inProgress)).toBe(true);
    expect(f.months[2]).toMatchObject({ income: 0, expenses: 0, saved: 0, share: null });
    expect(f.months[0]).toMatchObject({ saved: -0.1, share: -1 });
    expect(f.total).toEqual({ income: 0.3, expenses: 0.3, saved: 0, share: 0 });
    expect(f.average).toMatchObject({
      months: 12,
      from: '2025-01',
      to: '2025-12',
      income: 0.03,
      expenses: 0.03,
    });
    expect(f.best).toEqual({ month: '2025-02', saved: 0.1, income: 0.2, expenses: 0.1 });
    expect(f.costliest).toEqual({ month: '2025-01', expenses: 0.2 });
  });

  it('a month ending on the last day is finished on that day', () => {
    const f = flow(2026, '2026-01-31', '2026-01-01', [{ month: '2026-01', income: 100, expenses: 40 }]);
    expect(f.months).toEqual([
      {
        month: '2026-01',
        income: 100,
        expenses: 40,
        saved: 60,
        share: 0.6,
        inProgress: false,
        complete: true,
      },
    ]);
  });
});

describe('categories at the edges', () => {
  it('a finished year has no current month', () => {
    const c = categories(2025, '2026-02-01', '2024-01-01', [
      { categoryId: 1, name: 'Jedzenie', month: '2025-12', expenses: 1200 },
      { categoryId: 1, name: 'Jedzenie', month: '2024-12', expenses: 600 },
    ]);
    expect(c.months).toHaveLength(12);
    expect(c.current).toBeNull();
    expect(c.rows).toEqual([
      { id: 1, name: 'Jedzenie', average: 100, previous: 50, change: 1, current: null },
    ]);
  });

  it('only the month still going on: averages are zero and only the current amounts show', () => {
    const c = categories(2026, '2026-01-15', '2026-01-10', [
      { categoryId: 2, name: 'Żywność', month: '2026-01', expenses: 30 },
      { categoryId: 3, name: 'Zdrowie', month: '2026-01', expenses: 20 },
    ]);
    expect(c.months).toEqual([]);
    expect(c.earlier).toEqual([]);
    expect(c.rows.map((r) => [r.name, r.average, r.previous, r.current])).toEqual([
      ['Zdrowie', 0, null, 20],
      ['Żywność', 0, null, 30],
    ]);
    expect(c.total).toMatchObject({ average: 0, current: 50 });
  });
});

describe('loanYears at the year turn', () => {
  const row = (n: number, date: string, interest: number, principal: number, balance: number) => ({
    n,
    date,
    rate: 7,
    payment: interest + principal,
    interest,
    principal,
    overpayment: 0,
    balance,
  });

  it('31 December and 1 January fall into different years', () => {
    const rows = [row(1, '2026-12-31', 0.1, 0.2, 99.7), row(2, '2027-01-01', 0.2, 0.1, 99.6)];
    const l = loanYears([{ id: 1, name: 'Pożyczka', rows, owed: () => rows.at(-1)!.balance }], '2027-01-01');
    expect(l.years).toEqual([
      { year: 2026, count: 1, paid: 0.3, interest: 0.1, principal: 0.2, overpayment: 0 },
      { year: 2027, count: 1, paid: 0.3, interest: 0.2, principal: 0.1, overpayment: 0 },
    ]);
    expect(l.total).toEqual({ count: 2, paid: 0.6, interest: 0.3, principal: 0.3, overpayment: 0 });
    expect(l.loans).toEqual([{ id: 1, name: 'Pożyczka', balance: 99.6, paidCount: 2 }]);
  });

  it('no loans give zeros', () => {
    expect(loanYears([], '2026-12-31')).toEqual({
      years: [],
      total: { count: 0, paid: 0, interest: 0, principal: 0, overpayment: 0 },
      loans: [],
    });
  });
});

describe('net wealth', () => {
  const end = '2026-12-31';
  const rich = account({ balance: 50_000, balanceDate: end, days: [{ date: '2025-01-01', amount: 50_000 }] });
  const terms: LoanTerms = { amount: 12_000, firstDue: '2026-04-10', months: 12, rate: 6, kind: 'equal' };
  const g = (x: number) => Math.round(x * 100);

  it('is the total less every loan, to the grosz, on each checkpoint', () => {
    const started = loanOf(terms);
    const paidOff = loanOf({ ...terms, firstDue: '2025-06-10', months: 14 }, [], 2);
    const overpaid = loanOf(
      { ...terms, firstDue: '2025-06-10', months: 60 },
      [{ type: 'overpayment', date: '2026-08-05', amount: 2000, effect: 'shorter' }],
      3,
    );
    const loans = [started, paidOff, overpaid];
    const { points, quarters } = netWorth(2026, end, [rich], [], loans);
    expect(points).toHaveLength(13);
    for (const p of [...points, ...quarters]) {
      const debt = loans.reduce((s, l) => s + g(l.owed(p.date)), 0);
      expect(g(p.debt)).toBe(debt);
      expect(g(p.net!)).toBe(g(p.total!) - debt);
    }
    const at = (day: string, l: (typeof loans)[0]) => l.owed(day);
    // Started in March, a month before the first installment.
    expect([at('2026-02-28', started), at('2026-03-31', started)]).toEqual([0, 12_000]);
    expect(at('2025-12-31', paidOff)).toBeGreaterThan(0);
    expect(at('2026-07-31', paidOff)).toBe(0);
    // The overpayment of 5 August belongs to the installment of 10 July, but was not paid yet at the end of July.
    expect(g(at('2026-08-04', overpaid)) - g(at('2026-08-05', overpaid))).toBe(200_000);
    expect(at('2026-07-31', overpaid)).toBe(at('2026-08-04', overpaid));
  });

  it('adds what things are worth to net wealth, but not to the total or its growth', () => {
    const home = (day: string) => (day >= '2026-03-15' ? 400_000.01 : 0);
    const plain = netWorth(2026, end, [rich], [], [loanOf(terms)]);
    const { points, quarters, change } = netWorth(2026, end, [rich], [], [loanOf(terms)], home);
    expect(change).toBe(plain.change);
    expect(points[2]).toMatchObject({ date: '2026-02-28', things: 0, net: plain.points[2]!.net });
    for (const [i, p] of points.entries()) {
      expect(p.total).toBe(plain.points[i]!.total);
      expect(g(p.net!)).toBe(g(plain.points[i]!.net!) + g(home(p.date)));
    }
    expect(quarters.at(-1)!.things).toBe(400_000.01);
  });

  it('counts deposits in savings, so money moved to one does not change the total', () => {
    // 1 000 left the account on 15 March and went to a deposit worth 1 000.50 at the end of the month.
    const moved = account({ days: [...account().days, { date: '2026-03-15', amount: -1_000 }] });
    const deposit = (day: string) => (day >= '2026-03-15' ? (day >= '2026-04-01' ? 1_001.2 : 1_000.5) : 0);
    const plain = netWorth(2026, end, [account()], []);
    const { points, change } = netWorth(2026, end, [moved], [], [], () => 0, deposit);
    expect(points[3]).toMatchObject({ date: '2026-03-31', deposits: 1_000.5 });
    expect(g(points[2]!.total!)).toBe(g(plain.points[2]!.total!) + 100_000);
    expect(g(points[3]!.total!)).toBe(g(plain.points[3]!.total!) + 100_050);
    expect(change).toBe(plain.change! + 1.2);
  });

  it('may be below zero, and is not known where the total is not', () => {
    const late = account({
      balance: 100,
      balanceDate: '2026-06-30',
      days: [{ date: '2026-05-05', amount: 10 }],
    });
    const { points } = netWorth(2026, end, [late], [], [loanOf(terms)]);
    expect(points[3]).toMatchObject({ date: '2026-03-31', total: null, debt: 12_000, net: null });
    expect(points.at(-1)!.net).toBeLessThan(0);
  });
});
