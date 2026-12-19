import { describe, expect, it } from 'vitest';
import { byYear, lasting, profitAt, profitShareAt, rangeStart, type Series } from './model';

const series: Series = {
  real: false,
  currency: 'PLN',
  currencies: ['PLN'],
  dates: ['2024-06-28', '2024-12-31', '2025-01-02', '2025-06-30'],
  value: [100, 90, 150, 60],
  cost: [100, 100, 100, 50],
  realized: [0, 0, 0, 25],
  income: [0, 5, 5, 5],
  bought: [100, 100, 100, 100],
  trades: [],
  periods: { total: [], open: [] },
  market: null,
  estimated: [],
};

describe('investment model', () => {
  it('counts the result with and without closed trades', () => {
    expect(profitAt(series, 3, 'total')).toBe(40);
    expect(profitAt(series, 3, 'open')).toBe(10);
    expect(profitShareAt(series, 3, 'total')).toBe(0.4);
    expect(profitShareAt(series, 3, 'open')).toBe(0.2);
  });
  it('finds the start of a range', () => {
    expect(rangeStart(series.dates, 'all')).toBe(0);
    expect(rangeStart(series.dates, 'ytd')).toBe(1);
    expect(rangeStart(series.dates, '6m')).toBe(1);
  });
  it('sums up years, newest first', () => {
    expect(byYear(series, 'total').map((r) => [r.year, r.profit, r.change])).toEqual([
      ['2025', 40, 45],
      ['2024', -5, -5],
    ]);
  });
  it('names durations', () => {
    expect(lasting('2024-01-01', '2024-01-05')).toBe('5 dni');
    expect(lasting('2020-01-01', '2024-04-01')).toBe('4 lata i 3 miesiące');
  });
});
