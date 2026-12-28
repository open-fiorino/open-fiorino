import { describe, expect, it } from 'vitest';
import type { Queryable } from '../db/db.service.js';
import {
  balanceOn,
  balancesAfter,
  type BalanceEvent,
  dailyBalances,
  dayTotals,
  replayBalance,
  restoreBalance,
} from './balance.js';

const file = (amount: number, date: string): BalanceEvent => ({ amount, date, source: 'file' });
const typed = (amount: number, date: string): BalanceEvent => ({ amount, date, source: 'manual' });

describe('replayBalance', () => {
  it('is gone when nothing is left', () => {
    expect(replayBalance([])).toBeNull();
  });

  it('keeps the newest statement, whatever the upload order', () => {
    const dec = file(1500, '2026-12-31');
    expect(replayBalance([dec, file(1000, '2026-11-30')])).toEqual(dec);
    expect(replayBalance([file(1000, '2026-11-30'), dec])).toEqual(dec);
  });

  it('a statement of the same day replaces the one before', () => {
    const again = file(1501, '2026-12-31');
    expect(replayBalance([typed(1, '2026-12-31'), file(1500, '2026-12-31'), again])).toEqual(again);
  });

  it('a balance typed by hand wins over older uploads, even with an earlier day', () => {
    const hand = typed(1300, '2026-12-15');
    expect(replayBalance([file(1500, '2026-12-31'), hand])).toEqual(hand);
  });

  it('a newer statement uploaded later replaces the typed balance', () => {
    const jan = file(1900, '2027-01-31');
    expect(replayBalance([typed(1300, '2026-12-15'), jan])).toEqual(jan);
  });

  it('an older statement uploaded later leaves the typed balance', () => {
    const hand = typed(1300, '2026-12-15');
    expect(replayBalance([hand, file(1000, '2026-11-30')])).toEqual(hand);
  });
});

describe('restoreBalance', () => {
  const fake = (hit: boolean, events: BalanceEvent[]) => {
    const calls: { sql: string; params: unknown[] }[] = [];
    const answers: unknown[][] = [hit ? [{ '?column?': 1 }] : [], events, []];
    const q: Queryable = {
      query: <T>(sql: string, params: unknown[] = []) => {
        calls.push({ sql, params });
        return Promise.resolve((answers[calls.length - 1] ?? []) as T[]);
      },
    };
    return { q, calls };
  };

  it('leaves the account alone when the undone statement did not set its balance', async () => {
    const { q, calls } = fake(false, []);
    await restoreBalance(q, 7, 3);
    expect(calls).toHaveLength(1);
    expect(calls[0].params).toEqual([7, 3]);
  });

  it('replays what is left and writes the winning balance', async () => {
    const hand = typed(-12.34, '2026-12-15');
    const { q, calls } = fake(true, [file(1000, '2026-11-30'), hand]);
    await restoreBalance(q, 7, 3);
    expect(calls).toHaveLength(3);
    expect(calls[1].params).toEqual([7, 3]);
    expect(calls[2].sql).toContain('UPDATE bank_accounts');
    expect(calls[2].params).toEqual([7, -12.34, '2026-12-15', 'manual']);
  });

  it('clears the balance when no other source is left', async () => {
    const { q, calls } = fake(true, []);
    await restoreBalance(q, 7, 3);
    expect(calls[2].params).toEqual([7, null, null, null]);
  });
});

describe('balanceOn', () => {
  const moves = [
    { id: 1, date: '2026-12-01', amount: 1000 },
    { id: 2, date: '2026-12-05', amount: -200.1 },
    { id: 3, date: '2026-12-05', amount: -0.2 },
    { id: 4, date: '2026-12-10', amount: 50 },
  ];
  const known = { amount: 2000, date: '2026-12-05' };

  it('is unknown without a known balance', () => {
    expect(balanceOn(null, moves, '2026-12-05')).toBeNull();
    expect(balancesAfter(null, moves).size).toBe(0);
    expect(dailyBalances(null, moves, '2026-12-01', '2026-12-10')).toEqual([]);
  });

  it('is the known one on its own day', () => {
    expect(balanceOn(known, moves, '2026-12-05')).toBe(2000);
  });

  it('adds what came after the known day', () => {
    expect(balanceOn(known, moves, '2026-12-09')).toBe(2000);
    expect(balanceOn(known, moves, '2026-12-10')).toBe(2050);
  });

  it('takes away what came after the day before the known one', () => {
    expect(balanceOn(known, moves, '2026-12-04')).toBe(2200.3);
    expect(balanceOn(known, moves, '2026-11-30')).toBe(1200.3);
  });

  it('gives the balance after each of several moves of one day, in the order of ids', () => {
    const after = balancesAfter(known, [...moves].reverse());
    expect([...after.entries()]).toEqual([
      [1, 2200.3],
      [2, 2000.2],
      [3, 2000],
      [4, 2050],
    ]);
  });

  it('gives the end of every day of a range', () => {
    expect(dailyBalances(known, moves, '2026-11-30', '2026-12-02')).toEqual([1200.3, 2200.3, 2200.3]);
    expect(dailyBalances(known, moves, '2026-12-09', '2026-12-10')).toEqual([2000, 2050]);
    expect(dailyBalances(known, moves, '2026-12-10', '2026-12-09')).toEqual([]);
  });
});

describe('dayTotals', () => {
  it('sums each day to a grosz, oldest first', () => {
    const moves = [
      { id: 3, date: '2026-12-02', amount: 0.1 },
      { id: 1, date: '2026-12-01', amount: -10 },
      { id: 2, date: '2026-12-02', amount: 0.2 },
    ];
    expect(dayTotals(moves)).toEqual([
      { date: '2026-12-01', amount: -10 },
      { date: '2026-12-02', amount: 0.3 },
    ]);
  });

  it('is empty without moves', () => {
    expect(dayTotals([])).toEqual([]);
  });
});

describe('a balance typed for a day of the history', () => {
  const moves = [
    { id: 1, date: '2026-12-01', amount: 5000 },
    { id: 2, date: '2026-12-10', amount: -900 },
  ];
  const typedOn = { amount: 4500, date: '2026-12-05' };

  it('gives the start before the first transaction and today', () => {
    expect(balanceOn(typedOn, moves, '2026-11-30')).toBe(-500);
    expect(balanceOn(typedOn, moves, '2026-12-28')).toBe(3600);
  });

  it('keeps today and moves the start back when an older file adds earlier moves', () => {
    const older = [{ id: 3, date: '2026-11-15', amount: -250 }, ...moves];
    expect(balanceOn(typedOn, older, '2026-12-28')).toBe(3600);
    expect(balanceOn(typedOn, older, '2026-11-14')).toBe(-250);
  });
});
