import { describe, expect, it } from 'vitest';
import { type Dividend, isApproximate, lastYear, missing, perShareThen } from './dividends.js';
import type { EngineInstrument, EngineOp } from './engine.js';

const TODAY = '2026-12-24';
const share = (o: Partial<EngineInstrument> = {}): EngineInstrument => ({
  id: 1,
  currency: 'PLN',
  prices: [],
  splits: [],
  ...o,
});
let id = 0;
const op = (type: string, date: string, quantity: number | null, o: Partial<EngineOp> = {}): EngineOp => ({
  id: ++id,
  accountId: 1,
  instrumentId: 1,
  type,
  date,
  time: `${date}T10:00:00`,
  quantity,
  price: null,
  amount: type === 'dividend' ? 10 : -100,
  currency: 'PLN',
  ...o,
});
const JUNE: Dividend = { date: '2026-06-10', amount: 5 };
const found = (ops: EngineOp[], s = share(), dividends = [JUNE], today = TODAY) =>
  missing(ops, s, dividends, today).map((m) => [m.accountId, m.quantity, m.perShare, m.total]);

describe('dividends missing from the history', () => {
  it('are of shares held the evening before', () => {
    expect(found([op('buy', '2026-06-09', 10)])).toEqual([[1, 10, 5, 50]]);
    expect(found([op('buy', '2026-06-10', 10)])).toEqual([]);
    // Sold on the very day without the right: the dividend is still theirs.
    expect(found([op('buy', '2026-01-05', 10), op('sell', '2026-06-10', 10)])).toEqual([[1, 10, 5, 50]]);
    expect(found([op('buy', '2026-01-05', 10), op('sell', '2026-06-09', 10)])).toEqual([]);
    expect(found([op('buy', '2026-01-05', 10), op('sell', '2026-06-09', 4)])).toEqual([[1, 6, 5, 30]]);
  });

  it('count each account on its own', () => {
    const ops = [
      op('buy', '2026-01-05', 10),
      op('buy', '2026-02-05', 3, { accountId: 2 }),
      op('dividend', '2026-06-25', null, { accountId: 2 }),
    ];
    expect(found(ops)).toEqual([[1, 10, 5, 50]]);
  });

  it('come 60 days after the day without the right, and a payout until then means none is missing', () => {
    const buy = op('buy', '2026-01-05', 10);
    expect(found([buy], share(), [JUNE], '2026-08-08')).toEqual([]);
    expect(found([buy], share(), [JUNE], '2026-08-09')).toHaveLength(1);
    for (const day of ['2026-06-10', '2026-08-09'])
      expect(found([buy, op('dividend', day, null)])).toEqual([]);
    for (const day of ['2026-06-09', '2026-08-10'])
      expect(found([buy, op('dividend', day, null)])).toHaveLength(1);
    // Taken back by the broker, or of another share.
    expect(found([buy, op('dividend', '2026-06-20', null, { amount: -10 })])).toHaveLength(1);
    expect(found([buy, op('dividend', '2026-06-20', null, { instrumentId: 2 })])).toHaveLength(1);
  });

  it('speak of shares as they were then after a later split', () => {
    const split = share({ splits: [{ date: '2026-09-01', ratio: 10 }] });
    // Stored for today's share: 0.50 zł, which was 5 zł for one of then.
    expect(found([op('buy', '2026-01-05', 10)], split, [{ date: '2026-06-10', amount: 0.5 }])).toEqual([
      [1, 10, 5, 50],
    ]);
    expect(perShareThen({ date: '2026-06-10', amount: 0.5 }, split.splits)).toBe(5);
    expect(perShareThen({ date: '2026-09-01', amount: 0.5 }, split.splits)).toBe(0.5);
  });
});

describe('an amount turned into zloty by the source', () => {
  it('is of a Warsaw listing with a foreign ISIN, or none known', () => {
    expect(isApproximate('PZU.PL', 'PLPZU0000011')).toBe(false);
    expect(isApproximate('PZU.WA', 'PLPZU0000011')).toBe(false);
    expect(isApproximate('ASB.PL', 'CY1000031710')).toBe(true);
    expect(isApproximate('XYZ.PL', null)).toBe(true);
    expect(isApproximate('AAPL.US', null)).toBe(false);
  });
});

describe('dividends of the last 12 months', () => {
  const at = (...days: string[]) => days.map((date) => ({ date, amount: 1 }));
  it('add up for yearly, half-yearly and quarterly payers', () => {
    expect(lastYear(at('2025-06-10', '2026-06-10'), TODAY)).toBe(1);
    expect(lastYear(at('2025-12-10', '2026-06-10', '2026-12-10'), TODAY)).toBe(2);
    expect(lastYear(at('2025-12-28', '2026-03-28', '2026-06-28', '2026-09-28', '2026-12-28'), TODAY)).toBe(4);
  });
  it('leave out one of exactly a year ago and one to come', () => {
    expect(lastYear(at('2025-12-24', '2026-12-25'), TODAY)).toBe(0);
    expect(lastYear(at('2025-12-25', '2026-12-24'), TODAY)).toBe(2);
  });
});
