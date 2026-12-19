import { describe, expect, it } from 'vitest';
import { Sort } from './sort';

const rows = [
  { name: 'Żaba', amount: 5, of: [1] },
  { name: 'ananas', amount: null, of: [3] },
  { name: 'Ćma', amount: -2, of: [2] },
];
const names = (s: Sort, by = {}) => s.rows(rows, by).map((r) => r.name);

describe('Sort', () => {
  it('keeps the given order until a column is picked', () => {
    expect(names(new Sort())).toEqual(['Żaba', 'ananas', 'Ćma']);
  });
  it('sorts Polish names and turns round on the second click', () => {
    const s = new Sort();
    s.pick('name', false);
    expect(names(s)).toEqual(['ananas', 'Ćma', 'Żaba']);
    s.pick('name', false);
    expect(names(s)).toEqual(['Żaba', 'Ćma', 'ananas']);
  });
  it('starts numbers from the largest and leaves empty ones last both ways', () => {
    const s = new Sort('name');
    s.pick('amount', true);
    expect(s.order()).toBe('-amount');
    expect(names(s)).toEqual(['Żaba', 'Ćma', 'ananas']);
    s.pick('amount', true);
    expect(names(s)).toEqual(['Ćma', 'Żaba', 'ananas']);
  });
  it('reads nested values and own getters', () => {
    expect(names(new Sort('of.0'))).toEqual(['Żaba', 'Ćma', 'ananas']);
    expect(names(new Sort('-x'), { x: (r: { of: number[] }) => r.of[0] })).toEqual(['ananas', 'Ćma', 'Żaba']);
  });
  it('may live elsewhere', () => {
    let kept = '';
    const s = new Sort('-amount', { get: () => kept, set: (v) => (kept = v) });
    s.pick('amount', true);
    expect(kept).toBe('amount');
  });
});
