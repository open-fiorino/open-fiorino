import { describe, expect, it } from 'vitest';
import { addMonths, monthRange, shiftMonth } from './dates.js';

describe('months', () => {
  it('moves a day by months, to the last day where a month is shorter', () => {
    expect(addMonths('2026-12-15', 1)).toBe('2027-01-15');
    expect(addMonths('2026-12-31', 2)).toBe('2027-02-28');
    expect(addMonths('2027-12-31', 2)).toBe('2028-02-29');
    expect(addMonths('2026-03-31', -1)).toBe('2026-02-28');
    expect(addMonths('2024-02-29', 48)).toBe('2028-02-29');
    expect(addMonths('2028-01-01', -1)).toBe('2027-12-01');
    expect(addMonths('2024-01-31', 2)).toBe('2024-03-31');
    expect(addMonths('2026-05-31', 0)).toBe('2026-05-31');
  });

  it('moves a month and knows its days', () => {
    expect(shiftMonth('2026-12', 1)).toBe('2027-01');
    expect(shiftMonth('2026-01', -1)).toBe('2025-12');
    expect(shiftMonth('2026-06', -30)).toBe('2023-12');
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
  });
});
