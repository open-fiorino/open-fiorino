import { describe, expect, it } from 'vitest';
import { barDomain, between, nearest, ticks, timeTicks } from './geometry';

describe('chart geometry', () => {
  it('splits the area where the lines cross', () => {
    const r = between([
      { x: 0, a: 0, b: 10 },
      { x: 10, a: 20, b: 10 },
    ]);
    expect(r.aboveLine).toBe('M0.0 0.0L5.0 10.0');
    expect(r.belowLine).toBe('M5.0 10.0L10.0 20.0');
  });

  it('makes round ticks that include zero', () => {
    expect(ticks(-1200, 2600)).toEqual([-1000, 0, 1000, 2000]);
    expect(ticks(0, 0).length).toBeGreaterThan(0);
  });

  it('labels years on long ranges and months on short ones', () => {
    const t = (s: string) => Date.parse(s);
    expect(timeTicks(t('2015-03-10'), t('2026-12-22'), 6).map((x) => x.label)).toEqual([
      '2017',
      '2019',
      '2021',
      '2023',
      '2025',
    ]);
    expect(timeTicks(t('2025-11-10'), t('2026-04-22'), 6).map((x) => x.label)).toEqual([
      'gru',
      '2026',
      'lut',
      'mar',
      'kwi',
    ]);
  });

  it('finds the nearest index', () => {
    expect([-5, 4, 6, 99].map((x) => nearest([0, 10, 20], x))).toEqual([0, 0, 1, 2]);
  });

  it('starts bars at zero and ends on round ticks', () => {
    expect(barDomain([12900, 15900, 8000])).toEqual({
      min: 0,
      max: 20000,
      ticks: [0, 5000, 10000, 15000, 20000],
    });
    expect(barDomain([-0.12, 0.38])).toEqual({ min: -0.2, max: 0.4, ticks: [-0.2, 0, 0.2, 0.4] });
    expect(barDomain([])).toEqual({ min: 0, max: 1, ticks: [0] });
  });
});
