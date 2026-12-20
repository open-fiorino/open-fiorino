import { describe, expect, it } from 'vitest';
import { runway } from './runway';

describe('how long the money lasts', () => {
  it('counts whole months, the FIRE amount and the part reached', () => {
    expect(runway(60_000, 5000, 4)).toEqual({ months: 12, fire: 1_500_000, part: 0.04 });
    expect(runway(59_999.99, 5000, 4)!.months).toBe(11);
    expect(runway(0.3, 0.1, 4)!.months).toBe(3);
  });
  it('another rate moves only the FIRE amount', () => {
    expect(runway(60_000, 5000, 3)).toMatchObject({ months: 12, fire: 2_000_000 });
  });
  it('never ends without spending, and is all there', () => {
    expect(runway(1000, 0, 4)).toEqual({ months: Infinity, fire: 0, part: 1 });
  });
  it('is nothing with no savings or with a debt on the account', () => {
    expect(runway(0, 5000, 4)).toMatchObject({ months: 0, part: 0 });
    expect(runway(-300, 5000, 4)).toMatchObject({ months: 0, part: 0 });
  });
  it('says nothing without data', () => {
    expect(runway(1000, null, 4)).toBeNull();
    expect(runway(1000, 100, null)).toBeNull();
    expect(runway(1000, 100, 0)).toBeNull();
    expect(runway(1000, -1, 4)).toBeNull();
  });
});
