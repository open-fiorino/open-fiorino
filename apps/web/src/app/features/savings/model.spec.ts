import { describe, expect, it } from 'vitest';
import { enabled, ratioName, recommend, weeks } from './model';

describe('recommend', () => {
  it('picks the method with most points', () => {
    expect(recommend([2, 0, 1])).toBe('jars');
    expect(recommend([1, 0, 0])).toBe('503020');
    expect(recommend([0, 2, 0])).toBe('envelopes');
    expect(recommend([2, 1, 2])).toBe('week52');
    expect(recommend([])).toBe('envelopes');
    expect(recommend([9, 9, 9, 9, 9, 9, 9, 9])).toBe('envelopes');
  });
});

describe('names', () => {
  it('names the split and what is switched on', () => {
    expect(ratioName({ needs: 60, wants: 25 })).toBe('60/25/15');
    expect(enabled({ budget: '503020', jars: true, payFirst: false, week52: true })).toEqual([
      '50/30/20',
      'Skarbonki celowe',
      'Wyzwanie 52 tygodni',
    ]);
  });
});

describe('weeks', () => {
  it('adds up to 13 780 zł either way', () => {
    for (const down of [false, true]) {
      const q = weeks(down);
      expect(q.reduce((s, x) => s + x.sum, 0)).toBe(13780);
    }
    expect(weeks(true)[0].items[0].amount).toBe(520);
  });
});
