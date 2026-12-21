import { describe, expect, it } from 'vitest';
import {
  addDays,
  addMonths,
  daysIn,
  firstWeekday,
  isMonth,
  place,
  placesBefore,
  sameDay,
  within,
} from './calendar-days';

describe('days of a calendar', () => {
  it('knows a real month', () => {
    expect(['2026-12', '2026-13', '2026-00', '2026-1', '', '2026-12-01'].map(isMonth)).toEqual([
      true,
      false,
      false,
      false,
      false,
      false,
    ]);
  });
  it('walks over the ends of months and years', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('0001-01', -1)).toBe('0000-12');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-29', 1)).toBe('2026-03-30');
    expect(sameDay('2027-01-31', 1)).toBe('2027-02-28');
    expect(sameDay('2028-02-29', 12)).toBe('2029-02-28');
    expect(sameDay('2026-12-05', -1)).toBe('2026-11-05');
  });
  it('counts days and the places before the first', () => {
    expect(daysIn('2028-02')).toBe(29);
    // 1 December 2026 is a Tuesday, 1 November a Sunday.
    expect(placesBefore('2026-12', 1)).toBe(1);
    expect(placesBefore('2026-12', 7)).toBe(2);
    expect(placesBefore('2026-11', 1)).toBe(6);
    expect(placesBefore('2026-11', 7)).toBe(0);
  });
  it('starts the week as the region does, on Monday when nobody knows', () => {
    expect(firstWeekday('pl-PL')).toBe(1);
    expect(firstWeekday('en-US')).toBe(7);
    expect(firstWeekday('!')).toBe(1);
  });
  it('keeps a value inside its limits', () => {
    expect(within('2026-12-05', '', '')).toBe('2026-12-05');
    expect(within('2026-12-05', '2026-12-10', '')).toBe('2026-12-10');
    expect(within('2026-12-05', '', '2026-12-01')).toBe('2026-12-01');
  });
  it('stands under the field, over it near the bottom, never off the screen', () => {
    const screen = { width: 390, height: 844 };
    const panel = { width: 300, height: 380 };
    expect(place({ left: 16, top: 100, bottom: 154 }, panel, screen)).toEqual({ left: 16, top: 160 });
    expect(place({ left: 200, top: 700, bottom: 754 }, panel, screen)).toEqual({ left: 82, top: 314 });
    // No room on either side: as low as it goes.
    expect(place({ left: 0, top: 200, bottom: 254 }, panel, { width: 390, height: 500 })).toEqual({
      left: 8,
      top: 112,
    });
  });
});
