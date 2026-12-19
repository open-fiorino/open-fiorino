import { describe, expect, it } from 'vitest';
import { workingDay, yearPart } from './calendar.js';

describe('workingDay', () => {
  it('moves over weekends and holidays, also one after another', () => {
    expect(workingDay('2026-03-11')).toBe('2026-03-11');
    expect(workingDay('2026-04-11')).toBe('2026-04-13');
    expect(workingDay('2026-11-11')).toBe('2026-11-12');
    // Easter Monday and Corpus Christi.
    expect(workingDay('2026-04-04')).toBe('2026-04-07');
    expect(workingDay('2027-05-27')).toBe('2027-05-28');
    // Christmas Eve is a day off since 2025; then two holidays and a weekend.
    expect(workingDay('2024-12-24')).toBe('2024-12-24');
    expect(workingDay('2026-12-24')).toBe('2026-12-28');
    expect(workingDay('2027-01-01')).toBe('2027-01-04');
  });
});

describe('yearPart', () => {
  it('counts every month as 30 days, or the days as they are', () => {
    expect(yearPart('2026-02-11', '2026-03-11', '30/360') * 360).toBeCloseTo(30);
    expect(yearPart('2026-01-31', '2026-03-31', '30/360') * 360).toBeCloseTo(60);
    expect(yearPart('2026-03-11', '2026-04-13', '30/360') * 360).toBeCloseTo(32);
    expect(yearPart('2026-02-11', '2026-03-11', 'act/365') * 365).toBeCloseTo(28);
    expect(yearPart('2026-02-11', '2026-03-11', 'act/360') * 360).toBeCloseTo(28);
  });
});
