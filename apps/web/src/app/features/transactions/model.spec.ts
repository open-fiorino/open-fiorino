import { describe, expect, it } from 'vitest';
import { hiddenLabel } from './model';

describe('hiddenLabel', () => {
  const day = (iso: string) => `[${iso}]`;

  it('names everyone it is hidden from and the day it shows again', () => {
    const p = {
      by: 'Ola',
      byId: 1,
      until: '2026-12-26',
      from: [
        { id: 2, name: 'Jan' },
        { id: 3, name: 'Kuba' },
      ],
    };
    expect(hiddenLabel(p, day)).toBe('ukryta przed: Jan, Kuba do [2026-12-26]');
  });

  it('has no day when shown only by hand', () => {
    expect(hiddenLabel({ by: 'Ola', byId: 1, until: null, from: [{ id: 2, name: 'Jan' }] }, day)).toBe(
      'ukryta przed: Jan',
    );
  });
});
