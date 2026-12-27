import { describe, expect, it } from 'vitest';
import { lookOf, tone } from './look';

describe('lookOf', () => {
  it('takes the colour and icon of the envelope', () => {
    expect(lookOf('Zakupy', { color: 3, icon: 'car' })).toEqual({ icon: 'car', color: 3 });
  });

  it('knows a category without an envelope by its name, in grey', () => {
    expect(lookOf('Transport', null)).toEqual({ icon: 'transport', color: null });
  });

  it('shows nothing without a category', () => {
    expect(lookOf(null, { color: 1, icon: 'food' })).toEqual({ icon: null, color: null });
  });
});

describe('tone', () => {
  it('colours income and spending but not a transfer', () => {
    expect([tone(10, false), tone(-10, false), tone(-10, true), tone(0, false)]).toEqual([
      'up',
      'down',
      '',
      '',
    ]);
  });
});
