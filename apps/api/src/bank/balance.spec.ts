import { describe, expect, it } from 'vitest';
import type { Queryable } from '../db/db.service.js';
import { type BalanceEvent, replayBalance, restoreBalance } from './balance.js';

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
