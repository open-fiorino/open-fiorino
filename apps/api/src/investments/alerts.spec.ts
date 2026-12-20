import { describe, expect, it } from 'vitest';
import { firedBy, type Limit, past, priceNow } from './alerts.js';

const above: Limit = { direction: 'above', price: 100, made: '2026-12-01' };
const below: Limit = { ...above, direction: 'below' };
const closes = (...list: [day: string, close: number][]) => list.map(([date, close]) => ({ date, close }));

describe('a price alert', () => {
  it('fires on the first close at or above, or at or below', () => {
    const days = closes(['2026-12-02', 99.99], ['2026-12-03', 100], ['2026-12-04', 120], ['2026-12-05', 90]);
    expect(firedBy(above, days, [])).toEqual({ date: '2026-12-03', close: 100 });
    expect(firedBy(below, days, [])).toEqual({ date: '2026-12-02', close: 99.99 });
  });

  it('counts exactly the price, also when a close was multiplied by a unit', () => {
    expect(past('above', 0.1 * 3, 0.3)).toBe(true);
    expect(past('below', 0.1 * 3, 0.3)).toBe(true);
    expect(past('above', 0.2999, 0.3)).toBe(false);
    expect(past('below', 0.3001, 0.3)).toBe(false);
  });

  it('leaves out the close of the day it was made and those before', () => {
    expect(firedBy(above, closes(['2026-11-30', 150], ['2026-12-01', 150]), [])).toBeNull();
    expect(firedBy(above, closes(['2026-12-01', 150], ['2026-12-02', 150]), [])?.date).toBe('2026-12-02');
  });

  it('waits over days without quotes', () => {
    expect(firedBy(above, [], [])).toBeNull();
    expect(firedBy(above, closes(['2026-12-02', 90], ['2026-12-20', 101]), [])?.date).toBe('2026-12-20');
  });

  it('a split is not a fall: the price follows it', () => {
    const splits = [
      { date: '2026-11-01', ratio: 5 },
      { date: '2026-12-10', ratio: 10 },
    ];
    const low: Limit = { direction: 'below', price: 80, made: '2026-12-01' };
    // Before the split a share cost 95, so today's 9.50 is no fall to 80.
    expect(priceNow(low, splits)).toBe(8);
    expect(firedBy(low, closes(['2026-12-09', 9.5], ['2026-12-10', 9.4]), splits)).toBeNull();
    expect(firedBy(low, closes(['2026-12-11', 7.9]), splits)?.close).toBe(7.9);
  });
});
