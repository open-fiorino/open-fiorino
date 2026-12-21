import { describe, expect, it } from 'vitest';
import { amountAt, chain, firstAmount, incomeOf, mean, type MonthInput } from './engine.js';
import { COLORS, freeColor, STARTING_ENVELOPES } from './starting.js';

const zl = (x: number) => x * 100;
const [FOOD, HEALTH, OUT] = [1, 2, 3];
/** The example of docs/calculations.md: December and January of one home. */
const december: MonthInput = {
  month: '2026-12',
  ended: true,
  income: zl(10_000),
  envelopes: new Map([
    [FOOD, { given: zl(2000), spent: zl(1800) }],
    [HEALTH, { given: zl(300), spent: zl(100) }],
    [OUT, { given: zl(500), spent: zl(650) }],
  ]),
  fixed: { given: zl(4000), spent: zl(4000) },
  jars: zl(1500),
  outside: zl(120),
};
const january: MonthInput = {
  ...december,
  month: '2027-01',
  ended: false,
  envelopes: new Map([
    [FOOD, { given: zl(2000), spent: 0 }],
    [HEALTH, { given: zl(300), spent: 0 }],
    [OUT, { given: zl(500), spent: 0 }],
  ]),
  outside: 0,
};
const keeps = new Set([HEALTH]);

describe('money passing from month to month', () => {
  it('counts the example of the docs', () => {
    const [dec, jan] = chain([december, january], keeps);
    // 10 000 − (2000 + 300 + 500) − 4000 − 1500
    expect(dec!.pool).toBe(zl(1700));
    // 1700 + 200 given back by food − 150 overspent − 120 in no envelope
    expect(jan!.passed).toBe(zl(1630));
    expect(jan!.pool).toBe(zl(1700 + 1630));
    expect(jan!.envelopes.get(HEALTH)).toEqual({ given: zl(300), carried: zl(200), spent: 0, left: zl(500) });
    expect(jan!.envelopes.get(FOOD)).toMatchObject({ carried: 0, left: zl(2000) });
  });
  it('gives nothing back while a month lasts, but what is overspent is gone at once', () => {
    const [, jan] = chain([{ ...december, ended: false }, january], keeps);
    expect(jan!.passed).toBe(zl(1700 - 150 - 120));
    expect(jan!.envelopes.get(HEALTH)!.carried).toBe(zl(200));
  });
  it('passes a debt on too, and starts from zero', () => {
    const [a, b] = chain([{ ...december, income: 0 }, january], keeps);
    expect(a!.passed).toBe(0);
    expect(b!.passed).toBe(zl(1630 - 10_000));
    expect(chain([], keeps)).toEqual([]);
  });
});

describe('amounts of months', () => {
  const rows = [
    { month: '2027-01', amount: 5 },
    { month: '2026-11', amount: 3 },
  ];
  it('go on until the next one set', () => {
    expect(['2026-10', '2026-11', '2026-12', '2027-01', '2027-05'].map((m) => amountAt(rows, m))).toEqual([
      0, 3, 3, 5, 5,
    ]);
  });
  it('start from the usual spending up to full 10 zł', () => {
    expect([0, 1, 1000, 1001].map(firstAmount)).toEqual([0, 1000, 1000, 2000]);
    expect(mean([])).toBeNull();
    expect(mean([1, 2])).toBe(2);
  });
});

describe('income of a month', () => {
  it('is the usual one before it comes, and the real one after', () => {
    expect(incomeOf(0, 900, 'coming')).toEqual({ amount: 900, usual: true });
    expect(incomeOf(1000, 900, 'coming')).toEqual({ amount: 1000, usual: true });
    expect(incomeOf(10, 900, 'now')).toEqual({ amount: 900, usual: true });
    expect(incomeOf(450, 900, 'now')).toEqual({ amount: 450, usual: false });
    expect(incomeOf(0, 900, 'past')).toEqual({ amount: 0, usual: false });
    expect(incomeOf(7, null, 'now')).toEqual({ amount: 7, usual: false });
  });
});

describe('colours', () => {
  it('go in the order of the list, then to the one used least', () => {
    expect(STARTING_ENVELOPES.map((e) => e.color)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(freeColor([])).toBe(1);
    expect(freeColor([1, 2, 4])).toBe(3);
    const all = Array.from({ length: COLORS - 1 }, (_, i) => i + 1);
    expect(freeColor(all)).toBe(0);
    expect(freeColor([...all, 0, 1])).toBe(2);
  });
});
