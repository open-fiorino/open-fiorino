import { describe, expect, it } from 'vitest';
import {
  accountsTrend,
  addedUp,
  ahead,
  depositsTrend,
  investmentsTrend,
  loansTrend,
  lowerSpending,
  monthEnds,
  onAccounts,
  pace,
  toSort,
  withPayments,
} from './engine.js';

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

describe('onAccounts', () => {
  it('adds balances in grosze at the rate of today and counts those it skips', () => {
    const s = onAccounts([
      { balance: 0.1, rate: 1 },
      { balance: 0.2, rate: 1 },
      { balance: -50, rate: 1 },
      { balance: 100, rate: 4.25 },
      { balance: 100, rate: null },
      { balance: null, rate: 1 },
    ]);
    expect(s).toEqual({ balance: 375.3, skipped: 2 });
    expect(onAccounts([])).toEqual({ balance: 0, skipped: 0 });
  });
});

describe('addedUp', () => {
  const rows = [
    { date: '2026-11-30', spent: 999 },
    { date: '2026-12-02', spent: 0.1 },
    { date: '2026-12-02', spent: 0.2 },
    { date: '2026-12-04', spent: 10 },
    { date: '2026-12-09', spent: 5 },
  ];
  it('gives one sum for each day so far; what is dated later counts today', () => {
    expect(addedUp(rows, '2026-12', '2026-12-05')).toEqual([0, 0.3, 0.3, 10.3, 15.3]);
  });
  it('ends with the month', () => {
    expect(addedUp(rows, '2026-12', '2027-01-15')).toHaveLength(31);
  });
});

describe('monthEnds', () => {
  it('goes back a year with the present month, over a short February', () => {
    const ends = monthEnds('2027-03-15');
    expect(ends).toHaveLength(12);
    expect(ends[0]).toBe('2026-04-30');
    expect(ends.slice(-2)).toEqual(['2027-02-28', '2027-03-15']);
  });
});

describe('accountsTrend', () => {
  const day = '2026-12-25';
  const pln = { id: 1, balance: 1000, rate: 1 };

  it('counts back from the balance of today to the first statement of all', () => {
    const t = accountsTrend(
      [pln, { id: 2, balance: 100, rate: 4 }],
      [
        { accountId: 1, month: '2026-09', amount: 300 },
        { accountId: 1, month: '2026-11', amount: -50 },
        { accountId: 1, month: '2026-12', amount: 200.1 },
        { accountId: 2, month: '2026-11', amount: 10 },
        { accountId: 2, month: '2026-12', amount: -5 },
      ],
      day,
    );
    expect(t).toEqual({ change: 180.1, line: [1219.9, 1400] });
  });

  it('is not held back by an account that began at zero', () => {
    const t = accountsTrend(
      [pln, { id: 2, balance: 70, rate: 1 }],
      [
        { accountId: 1, month: '2026-10', amount: 1 },
        { accountId: 2, month: '2026-12', amount: 70 },
      ],
      day,
    );
    expect(t).toEqual({ change: 70, line: [1000, 1000, 1070] });
  });

  it('has a line of one month with statements of one month, also when it began at zero', () => {
    expect(accountsTrend([pln], [{ accountId: 1, month: '2026-12', amount: 400 }], day)).toEqual({
      change: 400,
      line: [1000],
    });
    expect(accountsTrend([pln], [{ accountId: 1, month: '2026-12', amount: 1000 }], day).line).toEqual([
      1000,
    ]);
  });

  it('does not call an unknown change zero', () => {
    expect(accountsTrend([pln], [{ accountId: 1, month: '2026-11', amount: 5 }], day)).toEqual({
      change: null,
      line: [1000, 1000],
    });
    expect(accountsTrend([pln], [], day)).toEqual({ change: null, line: [] });
    expect(accountsTrend([], [], day)).toEqual({ change: null, line: [] });
  });
});

describe('investmentsTrend', () => {
  it('takes the result of the month, not the change of the value', () => {
    const dates = ['2026-11-29', '2026-11-30', '2026-12-01', '2026-12-25'];
    // 5,000 paid in on the first of December.
    expect(investmentsTrend(dates, [1000, 1010, 6010, 5990], [0, 10, 10, -10], '2026-12-25')).toEqual({
      change: -20,
      line: [1010, 5990],
    });
  });
  it('leaves a deposit and a withdrawal of the month out of its change', () => {
    const dates = ['2026-11-30', '2026-12-05', '2026-12-15', '2026-12-25'];
    // 2,000 paid in on the 5th, 500 taken out on the 15th.
    expect(investmentsTrend(dates, [1000, 3010, 2520, 2550], [0, 10, 20, 50], '2026-12-25')).toEqual({
      change: 50,
      line: [1000, 2550],
    });
  });
  it('counts from nothing in the first month, and knows nothing before it', () => {
    expect(investmentsTrend(['2026-12-10', '2026-12-25'], [100, 103], [0, 3], '2026-12-25')).toEqual({
      change: 3,
      line: [103],
    });
    expect(investmentsTrend([], [], [], '2026-12-25')).toEqual({ change: null, line: [] });
  });
});

describe('loansTrend', () => {
  const loan = {
    rows: [
      { date: '2026-11-10', principal: 100 },
      { date: '2026-12-10', principal: 101.5 },
      { date: '2026-12-30', principal: 102 },
    ],
    overpaid: [
      { date: '2026-11-20', amount: 7 },
      { date: '2026-12-20', amount: 50 },
    ],
    owed: (at: string) => (at < '2026-11-01' ? 0 : at < '2026-12-01' ? 1000 : 848.5),
  };
  it('adds the principal and the overpayments of the month so far', () => {
    expect(loansTrend([loan], '2026-12-25')).toEqual({ change: -151.5, line: [1000, 848.5] });
  });
  it('knows a month without an installment, and says nothing without a loan', () => {
    expect(loansTrend([loan], '2026-12-05').change).toBe(0);
    expect(loansTrend([{ ...loan, owed: () => 0 }], '2026-12-25').line).toEqual([]);
    expect(loansTrend([], '2026-12-25')).toEqual({ change: null, line: [] });
  });
});

describe('ahead', () => {
  const event = (date: string, amount: number, kind = 'payment') => ({ date, amount, kind });
  const events = [
    event('2026-12-28', 10),
    event('2026-12-31', 20, 'loan'),
    event('2027-01-02', 5000, 'income'),
    event('2027-01-02', 40),
    event('2027-01-05', 80),
  ];
  it('sums what leaves before the day of the next income', () => {
    expect(ahead(events, '2026-12-25')).toEqual({
      next: [events[0], events[1], events[3]],
      income: '2027-01-02',
      amount: 30,
    });
  });
  it('goes to the end of the month without a known income', () => {
    const own = events.filter((e) => e.kind !== 'income');
    expect(ahead(own, '2026-12-25')).toMatchObject({ income: null, amount: 30 });
    expect(ahead([], '2026-12-25')).toEqual({ next: [], income: null, amount: 0 });
  });
});

describe('depositsTrend', () => {
  it('starts with the first month with a deposit and tells the change of this one', () => {
    expect(depositsTrend([0, 0, 1_000, 1_004.05, 1_008.1])).toEqual({
      change: 4.05,
      line: [1_000, 1_004.05, 1_008.1],
    });
  });

  it('knows nothing without deposits, and no change with one month only', () => {
    expect(depositsTrend([0, 0])).toEqual({ change: null, line: [] });
    expect(depositsTrend([500])).toEqual({ change: null, line: [500] });
  });
});

describe('lowerSpending', () => {
  const both = { months: ['2026-10', '2026-11'], lastFile: '2026-12-20' };
  const months = (oct: number, nov: number, noRate = 0) => [
    { month: '2026-10', spent: oct, noRate: 0 },
    { month: '2026-11', spent: nov, noRate },
  ];

  it('compares the last two whole months, not the one in progress', () => {
    expect(lowerSpending('2026-12-28', months(3000, 2588), [both])).toEqual({
      month: '2026-11',
      before: '2026-10',
      spent: 2588,
      previous: 3000,
      less: 412,
    });
  });

  it('needs at least 5% less', () => {
    expect(lowerSpending('2026-12-28', months(2000, 1900), [both])).toMatchObject({ less: 100 });
    expect(lowerSpending('2026-12-28', months(2000, 1900.01), [both])).toBeNull();
  });

  it('needs at least 50 zł less', () => {
    expect(lowerSpending('2026-12-28', months(500, 450), [both])).toMatchObject({ less: 50 });
    expect(lowerSpending('2026-12-28', months(500, 450.01), [both])).toBeNull();
  });

  it('never speaks of higher or equal spending', () => {
    expect(lowerSpending('2026-12-28', months(2000, 2500), [both])).toBeNull();
    expect(lowerSpending('2026-12-28', months(2000, 2000), [both])).toBeNull();
    expect(lowerSpending('2026-12-28', months(0, 0), [both])).toBeNull();
  });

  it('crosses the turn of the year', () => {
    const spent = [
      { month: '2026-11', spent: 1000, noRate: 0 },
      { month: '2026-12', spent: 800, noRate: 0 },
    ];
    const account = { months: ['2026-11', '2026-12'], lastFile: '2027-01-02' };
    expect(lowerSpending('2027-01-05', spent, [account])).toMatchObject({
      month: '2026-12',
      before: '2026-11',
      less: 200,
    });
  });

  it('is silent when an account has no transaction in either month', () => {
    expect(
      lowerSpending('2026-12-28', months(3000, 2000), [both, { months: ['2026-10'], lastFile: null }]),
    ).toBeNull();
    expect(
      lowerSpending('2026-12-28', months(3000, 2000), [both, { months: ['2026-11'], lastFile: null }]),
    ).toBeNull();
    expect(lowerSpending('2026-12-28', months(3000, 2000), [])).toBeNull();
  });

  it('is silent with an old statement', () => {
    const old = { months: ['2026-10', '2026-11'], lastFile: '2026-11-27' };
    expect(lowerSpending('2026-12-28', months(3000, 2000), [old])).toBeNull();
    expect(lowerSpending('2026-12-27', months(3000, 2000), [old])).toMatchObject({ less: 1000 });
  });

  it('counts another currency by its rate, and is silent when a rate is missing', () => {
    const euro = { months: ['2026-10', '2026-11'], lastFile: '2026-12-01' };
    const spent = [...months(1000, 900), { month: '2026-11', spent: 42.5, noRate: 0 }];
    expect(lowerSpending('2026-12-28', spent, [both, euro])).toMatchObject({ spent: 942.5, less: 57.5 });
    expect(lowerSpending('2026-12-28', months(1000, 800, 1), [both, euro])).toBeNull();
  });
});

describe('withPayments', () => {
  const events = [
    { date: '2026-12-24', kind: 'payment', billId: 3, loanId: null },
    { date: '2026-12-25', kind: 'loan', billId: null, loanId: 7 },
    { date: '2026-12-28', kind: 'income', billId: 9, loanId: null },
  ];

  it('keeps every event while payments show', () => {
    expect(withPayments(events, true)).toEqual(events);
  });

  it('keeps only loan installments while payments are off', () => {
    expect(withPayments(events, false).map((e) => e.kind)).toEqual(['loan']);
  });
});

describe('toSort', () => {
  const counts = { uncategorized: 4, noEnvelope: 2 };

  it('keeps the counts with a budget', () => {
    expect(toSort('envelopes', counts)).toEqual(counts);
    expect(toSort('503020', counts)).toEqual(counts);
  });

  it('asks for nothing to sort without a budget', () => {
    expect(toSort('none', counts)).toEqual({ uncategorized: 0, noEnvelope: 0 });
  });
});
