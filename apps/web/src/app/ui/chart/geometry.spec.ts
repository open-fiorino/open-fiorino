import { describe, expect, it } from 'vitest';
import {
  allZero,
  barDomain,
  between,
  labelsThatFit,
  nearest,
  ticks,
  timeTicks,
  donutArcs,
  treemap,
  ribbons,
} from './geometry';

describe('chart geometry', () => {
  it('splits the area where the lines cross', () => {
    const r = between([
      { x: 0, a: 0, b: 10 },
      { x: 10, a: 20, b: 10 },
    ]);
    expect(r.aboveLine).toBe('M0.0 0.0L5.0 10.0');
    expect(r.belowLine).toBe('M5.0 10.0L10.0 20.0');
  });

  it('has nothing to draw only when no value differs from zero', () => {
    expect(allZero([0, 0, 0])).toBe(true);
    expect(allZero([null, 0, undefined])).toBe(true);
    expect(allZero([])).toBe(true);
    expect(allZero([0, null, 0.01])).toBe(false);
    expect(allZero([-5, 0])).toBe(false);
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

  it('labels days on ranges under three months, also across the year turn', () => {
    const t = (s: string) => Date.parse(s);
    expect(timeTicks(t('2026-12-20'), t('2027-01-10'), 5).map((x) => x.label)).toEqual([
      '20 gru',
      '25 gru',
      '30 gru',
      '4 sty',
      '9 sty',
    ]);
    const dst = timeTicks(t('2026-03-28'), t('2026-03-30'), 5);
    expect(dst.map((x) => x.label)).toEqual(['28 mar', '29 mar', '30 mar']);
    expect(dst[1].t - dst[0].t).toBe(86_400_000);
    expect(timeTicks(t('2028-02-28'), t('2028-03-01'), 5).map((x) => x.label)).toEqual([
      '28 lut',
      '29 lut',
      '1 mar',
    ]);
  });

  it('labels every twenty years on very long ranges', () => {
    const t = (s: string) => Date.parse(s);
    expect(timeTicks(t('2000-01-01'), t('2026-12-31'), 1).map((x) => x.label)).toEqual(['2000', '2020']);
  });

  it('draws nothing between lines that never part', () => {
    expect(
      between([
        { x: 0, a: 5, b: 5 },
        { x: 10, a: 7, b: 7 },
      ]),
    ).toEqual({ above: '', below: '', aboveLine: '', belowLine: '' });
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
    expect(barDomain([7], 1)).toEqual({ min: 0, max: 7, ticks: [0, 7] });
    expect(barDomain([0.1 + 0.2]).ticks).toEqual([0, 0.1, 0.2, 0.3]);
    expect(barDomain([0.1 + 0.2]).max).toBeCloseTo(0.3, 12);
  });
});

describe('donutArcs', () => {
  it('goes round once, leaves out empty parts and keeps the index of each', () => {
    const arcs = donutArcs([0.5, 0, 0.3, 0.2], 1);
    expect(arcs.map((a) => a.index)).toEqual([0, 2, 3]);
    expect(arcs.map((a) => a.start)).toEqual([0, 50, 80]);
    expect(arcs[0].length).toBe(49);
  });
  it('draws a single part as a whole ring and nothing without shares', () => {
    expect(donutArcs([0, 1])).toEqual([{ index: 1, start: 0, length: 100 }]);
    expect(donutArcs([0, 0])).toEqual([]);
  });
});

describe('treemap', () => {
  it('fills the box with areas that follow the values', () => {
    const tiles = treemap([1, 6, 0, 3], 200, 100);
    expect(tiles.map((t) => t.index)).toEqual([1, 3, 0]);
    const area = (t: { width: number; height: number }) => t.width * t.height;
    expect(tiles.map((t) => Math.round(area(t)))).toEqual([12000, 6000, 2000]);
    for (const t of tiles) {
      expect(t.x + t.width).toBeLessThanOrEqual(200.001);
      expect(t.y + t.height).toBeLessThanOrEqual(100.001);
    }
  });
  it('is empty without values', () => {
    expect(treemap([], 200, 100)).toEqual([]);
    expect(treemap([0], 200, 100)).toEqual([]);
  });
});

describe('ribbons', () => {
  it('meets inside without gaps and keeps room for labels outside', () => {
    const { size, items } = ribbons([30, 0, 10], 40, 100, { slot: 40, gap: 10 });
    expect(items).toEqual([
      { index: 0, outer: [0, 75], inner: [0, 75] },
      { index: 2, outer: [92.5, 117.5], inner: [75, 100] },
    ]);
    expect(size).toBe(125);
  });
  it('is empty without money', () => {
    expect(ribbons([1], 0, 100)).toEqual({ size: 0, items: [] });
    expect(ribbons([], 5, 100).items).toEqual([]);
  });
});

describe('labelsThatFit', () => {
  const list = (...a: Parameters<typeof labelsThatFit>) => [...labelsThatFit(...a)];
  it('keeps every label with room for all', () => {
    expect(list(3, 60, 30)).toEqual([0, 1, 2]);
  });
  it('thins them out evenly, with the first and the last always there', () => {
    expect(list(31, 24, 30)).toEqual([...Array.from({ length: 15 }, (_, i) => i * 2), 30]);
    expect(list(31, 10, 30)).toEqual([0, 5, 10, 15, 20, 25, 30]);
    expect(list(33, 10, 30)).toEqual([0, 5, 10, 15, 20, 25, 32]);
  });
  it('leaves two at most without any room, and none without columns', () => {
    expect(list(400, 0.2, 30)).toEqual([0, 399]);
    expect(list(1, 60, 30)).toEqual([0]);
    expect(list(0, 60, 30)).toEqual([]);
  });
});
