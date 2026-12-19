import { describe, expect, it } from 'vitest';
import { cents, defaultYear } from './model';

describe('tax model', () => {
  it('opens the newest year with rules', () => {
    expect(
      defaultYear([
        { year: 2027, supported: false },
        { year: 2026, supported: true },
        { year: 2025, supported: true },
      ]),
    ).toBe(2026);
    expect(defaultYear([{ year: 2030, supported: false }])).toBeNull();
  });

  it('adds money without float noise', () => {
    expect(cents([0.1, 0.2, 1000.07])).toBe(1000.37);
  });
});
