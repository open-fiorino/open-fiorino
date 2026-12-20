import { describe, expect, it } from 'vitest';
import { rateOn, unrecorded } from './reference.js';

const NBP = [
  { since: '2023-10-05', rate: 5.75 },
  { since: '2025-07-03', rate: 5 },
  { since: '2026-03-05', rate: 3.75 },
];
const TODAY = '2026-12-24';
const variable = { rateType: 'variable' as const, fixedUntil: null, firstDue: '2024-02-10' };

describe('the reference rate beside a loan', () => {
  it('is the one that applied on the day', () => {
    expect(rateOn(NBP, '2023-10-04')).toBeNull();
    expect(rateOn(NBP, '2023-10-05')).toBe(5.75);
    expect(rateOn(NBP, '2026-03-04')).toBe(5);
  });

  it('tells of changes after the last recorded rate, as one', () => {
    expect(unrecorded(variable, [], NBP, TODAY)).toEqual({ since: '2026-03-05', from: 5.75, to: 3.75 });
    expect(unrecorded(variable, ['2025-08-01'], NBP, TODAY)).toEqual({
      since: '2026-03-05',
      from: 5,
      to: 3.75,
    });
    expect(unrecorded(variable, ['2025-08-01', '2026-03-05'], NBP, TODAY)).toBeNull();
    // A rate typed in for a later day says nothing of today.
    expect(unrecorded(variable, ['2026-04-01', '2027-04-01'], NBP, TODAY)).toBeNull();
    expect(unrecorded(variable, ['2027-04-01'], NBP, TODAY)).not.toBeNull();
  });

  it('says nothing while the rate is fixed, and counts from the end of the fixed period', () => {
    expect(unrecorded({ ...variable, rateType: 'fixed' }, [], NBP, TODAY)).toBeNull();
    const periodic = (fixedUntil: string) => ({ ...variable, rateType: 'periodic' as const, fixedUntil });
    expect(unrecorded(periodic('2027-01-31'), [], NBP, TODAY)).toBeNull();
    expect(unrecorded(periodic('2025-12-31'), [], NBP, TODAY)).toMatchObject({ from: 5, to: 3.75 });
    expect(unrecorded(periodic('2026-06-30'), [], NBP, TODAY)).toBeNull();
    // Recorded while it was fixed: that is not a change after the move.
    expect(unrecorded(periodic('2025-12-31'), ['2025-10-01'], NBP, TODAY)).not.toBeNull();
  });

  it('says nothing when the rate came back, before the first known one or without any', () => {
    const back = [...NBP, { since: '2026-09-01', rate: 5.75 }];
    expect(unrecorded(variable, [], back, TODAY)).toBeNull();
    expect(unrecorded({ ...variable, firstDue: '2020-02-10' }, [], NBP, TODAY)).toBeNull();
    expect(unrecorded(variable, [], [], TODAY)).toBeNull();
    expect(unrecorded(variable, [], [...NBP, { since: '2027-01-08', rate: 3 }], TODAY)!.to).toBe(3.75);
  });
});
