import { describe, expect, it } from 'vitest';
import { belowPeak, falls, riseBack } from './falls';

const days = (n: number) => Array.from({ length: n }, (_, i) => `2026-01-${String(i + 1).padStart(2, '0')}`);
const of = (...line: number[]) => falls(days(line.length), line);

describe('falls from the highest point', () => {
  it('one fall: the top, the bottom and the day it was made up for', () => {
    const [fall, ...more] = of(1, 1.2, 1.08, 0.9, 1.1, 1.2, 1.3);
    expect(more).toEqual([]);
    expect(fall).toMatchObject({ peak: '2026-01-02', bottom: '2026-01-04', back: '2026-01-06' });
    expect(fall!.depth).toBeCloseTo(0.25, 12);
  });

  it('two falls are apart when the line was at the top in between', () => {
    expect(of(1, 0.9, 1, 0.8, 1.1).map((f) => [f.peak, f.bottom, f.back])).toEqual([
      ['2026-01-01', '2026-01-02', '2026-01-03'],
      ['2026-01-03', '2026-01-04', '2026-01-05'],
    ]);
  });

  it('one not made up yet has no end, and the way back is longer than the fall', () => {
    const [fall] = of(1, 0.7, 0.8);
    expect(fall).toMatchObject({ bottom: '2026-01-02', back: null });
    expect(belowPeak([1, 0.7, 0.8]).at(-1)).toBeCloseTo(-0.2, 12);
    expect(riseBack(0.2)).toBeCloseTo(0.25, 12);
  });

  it('a line that only rises or has one day never falls', () => {
    expect(of(1, 1, 1.1, 1.2)).toEqual([]);
    expect(of(1)).toEqual([]);
    expect(of()).toEqual([]);
    expect(of(1, 1 - 1e-12, 1)).toEqual([]);
  });

  it('starts from the last day of a flat top and from the first of equal bottoms', () => {
    expect(of(1, 1, 0.5, 0.5, 1)[0]).toMatchObject({ peak: '2026-01-02', bottom: '2026-01-03' });
  });

  it('knows a loss of everything', () => {
    expect(of(1, 0, 0)[0]).toMatchObject({ depth: 1, back: null });
    expect(riseBack(1)).toBe(Infinity);
  });
});
