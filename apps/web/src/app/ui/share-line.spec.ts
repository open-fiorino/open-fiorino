import { describe, expect, it } from 'vitest';
import { layout, levels, ticks, valueAt } from './share-line';

const BOX = { left: 48, top: 410, width: 984, height: 610 };

describe('card chart', () => {
  it('puts round levels around the values, zero among them', () => {
    expect(levels(0, 0.314)).toEqual([0, 0.1, 0.2, 0.3, 0.4]);
    expect(levels(-0.22, 0.48)).toEqual([-0.4, -0.2, 0, 0.2, 0.4, 0.6]);
    expect(levels(-1234, 0)).toEqual([-1500, -1000, -500, 0]);
    expect(levels(0, 0)).toEqual([0, 0.5]);
  });

  it('draws a loss below zero and a gain above it', () => {
    const at = layout(
      { dates: ['2026-01-01', '2026-02-01'], lines: [{ values: [0, -0.2], main: true }], axis: String },
      BOX,
    );
    expect(at.y(-0.2)).toBeGreaterThan(at.y(0));
    expect(at.y(-0.2)).toBeLessThanOrEqual(at.bottom);
    expect(at.x(0)).toBe(at.left);
    expect(at.x(1)).toBe(at.right);
  });

  it('puts a single day in the middle', () => {
    const at = layout({ dates: ['2026-01-01'], lines: [{ values: [0], main: true }], axis: String }, BOX);
    expect(at.x(0)).toBe((at.left + at.right) / 2);
  });

  it('names four months under the chart without repeating one', () => {
    const dates = Array.from({ length: 10 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}-01`);
    expect(ticks(dates)).toEqual([0, 3, 6, 9]);
    expect(ticks(['2026-01-01', '2026-01-02'])).toEqual([0]);
    expect(ticks([])).toEqual([]);
  });

  it('reads a value between two points on the straight line', () => {
    expect(valueAt([0, 10, 30], 1.5)).toBe(20);
    expect(valueAt([0, 10, 30], 2)).toBe(30);
    expect(valueAt([5], 0)).toBe(5);
  });
});
