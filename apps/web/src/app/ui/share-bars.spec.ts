import { describe, expect, it } from 'vitest';
import { barLayout } from './share-bars';
import { goalLayout } from './share-goal';

const BOX = { left: 48, top: 410, width: 984, height: 610 };

describe('card bars', () => {
  it('stands gains on the zero line and hangs losses below it, in proportion', () => {
    const at = barLayout([0.1, -0.05, null, ...Array<null>(9).fill(null)], BOX);
    const gain = at.bar(0);
    const loss = at.bar(1);
    expect(gain.y + gain.h).toBeCloseTo(at.zero, 9);
    expect(loss.y).toBe(at.zero);
    expect(gain.h).toBeCloseTo(loss.h * 2, 9);
    expect(gain.y).toBeCloseTo(BOX.top + 70, 9);
    expect(loss.y + loss.h).toBeCloseTo(BOX.top + 510, 9);
    expect(at.bar(2).h).toBe(0);
  });

  it('puts the zero line at the top when every month lost', () => {
    const at = barLayout([-0.02, -0.04, ...Array<null>(10).fill(null)], BOX);
    expect(at.zero).toBe(BOX.top + 70);
    expect(at.bar(1).y + at.bar(1).h).toBeCloseTo(BOX.top + 510, 9);
  });

  it('keeps a flat year on the bottom line', () => {
    expect(barLayout(Array<number>(12).fill(0), BOX).zero).toBe(BOX.top + 510);
  });
});

describe('card goal', () => {
  it('ends the dotted way on the goal at the month of the pace', () => {
    const at = goalLayout(
      { values: [0, 0.4, 0.6], goal: 1, start: '', now: '', ahead: { months: 2, label: '' }, axis: String },
      BOX,
    );
    expect(at.end).toBe(4);
    expect(at.x(4)).toBe(at.right);
    expect(at.y(1)).toBe(BOX.top + 70);
    expect(at.y(0)).toBe(at.bottom);
  });

  it('ends at the last month without a pace and raises the top past a goal exceeded', () => {
    const at = goalLayout({ values: [0, 1.5], goal: 1, start: '', now: '', axis: String }, BOX);
    expect(at.x(1)).toBe(at.right);
    expect(at.y(1.5)).toBe(BOX.top + 70);
    expect(at.y(1)).toBeGreaterThan(BOX.top + 70);
  });
});
