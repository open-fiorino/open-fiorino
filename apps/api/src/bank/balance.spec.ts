import { describe, expect, it } from 'vitest';
import { type BalanceEvent, replayBalance } from './balance.js';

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
