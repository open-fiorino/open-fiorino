import { describe, expect, it } from 'vitest';
import { rateOn } from './fx.js';

const table = { dates: ['2026-12-10', '2026-12-11', '2026-12-14'], rates: [4.2, 4.25, 4.3] };

describe('rateOn', () => {
  it('takes the table of the day', () => {
    expect(rateOn(table, '2026-12-11')).toBe(4.25);
  });

  it('takes the latest table before a day without one', () => {
    expect(rateOn(table, '2026-12-12')).toBe(4.25);
    expect(rateOn(table, '2026-12-13')).toBe(4.25);
    expect(rateOn(table, '2026-12-20')).toBe(4.3);
  });

  it('has no rate before the first table or without a table', () => {
    expect(rateOn(table, '2026-12-09')).toBeNull();
    expect(rateOn(undefined, '2026-12-11')).toBeNull();
    expect(rateOn({ dates: [], rates: [] }, '2026-12-11')).toBeNull();
  });

  it('takes the first table before it when clamped', () => {
    expect(rateOn(table, '2026-12-01', true)).toBe(4.2);
  });
});
