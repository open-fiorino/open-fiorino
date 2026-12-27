import { describe, expect, it } from 'vitest';
import { houseIndexIn, indexOn, quarterOf, type ThingTerms, worthOfAll, worthOn } from './engine.js';

const INDEX = [
  { quarter: '2025-Q1', value: 100 },
  { quarter: '2025-Q2', value: 110 },
  { quarter: '2025-Q3', value: 121 },
];
const home = (more: Partial<ThingTerms> = {}): ThingTerms => ({
  kind: 'home',
  boughtOn: '2025-02-10',
  price: 500_000,
  soldOn: null,
  values: [],
  ...more,
});
const car = (more: Partial<ThingTerms> = {}): ThingTerms => ({ ...home(more), kind: 'car', ...more });

describe('quarters of the index', () => {
  it('names the quarter of a day', () => {
    expect(quarterOf('2025-01-01')).toBe('2025-Q1');
    expect(quarterOf('2025-03-31')).toBe('2025-Q1');
    expect(quarterOf('2025-04-01')).toBe('2025-Q2');
    expect(quarterOf('2025-12-31')).toBe('2025-Q4');
  });

  it('takes the newest quarter published, or the first one before the index began', () => {
    expect(indexOn(INDEX, '2025-05-01')).toEqual(INDEX[1]);
    expect(indexOn(INDEX, '2026-01-01')).toEqual(INDEX[2]);
    expect(indexOn(INDEX, '2020-01-01')).toEqual(INDEX[0]);
    expect(indexOn([], '2025-05-01')).toBeNull();
  });
});

describe('one value', () => {
  it('is nothing before the purchase and the price on its day', () => {
    expect(worthOn(home(), INDEX, '2025-02-09')).toBeNull();
    expect(worthOn(home(), INDEX, '2025-02-10')).toEqual({ value: 500_000, estimate: null });
  });

  it('follows the index of a home after the purchase, marked with its quarter', () => {
    expect(worthOn(home(), INDEX, '2025-03-31')).toEqual({ value: 500_000, estimate: '2025-Q1' });
    expect(worthOn(home(), INDEX, '2025-04-01')).toEqual({ value: 550_000, estimate: '2025-Q2' });
    expect(worthOn(home(), INDEX, '2025-08-15')).toEqual({ value: 605_000, estimate: '2025-Q3' });
  });

  it('keeps the last quarter published for a quarter not published yet', () => {
    expect(worthOn(home(), INDEX, '2026-02-01')).toEqual({ value: 605_000, estimate: '2025-Q3' });
  });

  it('stays flat for a home bought in a quarter not published yet', () => {
    expect(worthOn(home({ boughtOn: '2026-01-05' }), INDEX, '2026-06-30')).toEqual({
      value: 500_000,
      estimate: '2025-Q3',
    });
  });

  it('stays flat without an index, when it could not be fetched', () => {
    expect(worthOn(home(), [], '2026-02-01')).toEqual({ value: 500_000, estimate: null });
  });

  it('stays flat for other things', () => {
    expect(worthOn(car({ price: 80_000 }), INDEX, '2026-02-01')).toEqual({ value: 80_000, estimate: null });
  });
});

describe('several values', () => {
  it('moves a car in a straight line between values and keeps the last one', () => {
    const c = car({
      boughtOn: '2025-01-01',
      price: 100_000,
      values: [{ date: '2025-01-11', value: 90_000 }],
    });
    expect(worthOn(c, INDEX, '2025-01-06')).toEqual({ value: 95_000, estimate: null });
    expect(worthOn(c, INDEX, '2025-01-11')).toEqual({ value: 90_000, estimate: null });
    expect(worthOn(c, INDEX, '2026-01-01')).toEqual({ value: 90_000, estimate: null });
  });

  it('bends the index of a home to meet the next typed value', () => {
    const h = home({ boughtOn: '2025-03-01', values: [{ date: '2025-07-29', value: 660_000 }] });
    // The index alone gives 605,000 on 29 July; the typed value is 9.09% above it.
    const half = worthOn(h, INDEX, '2025-05-15')!;
    expect(half.estimate).toBe('2025-Q2');
    expect(half.value).toBeGreaterThan(550_000);
    expect(half.value).toBeLessThan(605_000);
    expect(worthOn(h, INDEX, '2025-07-29')).toEqual({ value: 660_000, estimate: null });
    expect(worthOn(h, INDEX, '2025-09-30')).toEqual({ value: 660_000, estimate: '2025-Q3' });
  });

  it('follows the index from the last typed value', () => {
    const h = home({ boughtOn: '2025-01-15', values: [{ date: '2025-04-20', value: 700_000 }] });
    expect(worthOn(h, INDEX, '2025-08-01')).toEqual({ value: 770_000, estimate: '2025-Q3' });
  });

  it('moves a home from nothing in a straight line', () => {
    const h = home({ boughtOn: '2025-01-01', price: 0, values: [{ date: '2025-01-11', value: 1000 }] });
    expect(worthOn(h, INDEX, '2025-01-06')).toEqual({ value: 500, estimate: '2025-Q1' });
  });

  it('lets a value typed on the day of the purchase win over the price', () => {
    const h = car({ values: [{ date: '2025-02-10', value: 1 }] });
    expect(worthOn(h, INDEX, '2025-03-01')).toEqual({ value: 1, estimate: null });
  });

  it('reads values in any order', () => {
    const c = car({
      boughtOn: '2025-01-01',
      price: 100,
      values: [
        { date: '2025-01-21', value: 300 },
        { date: '2025-01-11', value: 200 },
      ],
    });
    expect(worthOn(c, INDEX, '2025-01-16')).toEqual({ value: 250, estimate: null });
  });
});

describe('a sale', () => {
  const sold = car({
    boughtOn: '2025-01-01',
    price: 100,
    soldOn: '2025-06-01',
    values: [{ date: '2025-07-01', value: 5 }],
  });

  it('counts up to the day before the sale and ignores values after it', () => {
    expect(worthOn(sold, INDEX, '2025-05-31')).toEqual({ value: 100, estimate: null });
    expect(worthOn(sold, INDEX, '2025-06-01')).toBeNull();
    expect(worthOn(sold, INDEX, '2026-01-01')).toBeNull();
  });

  it('leaves a sold thing out of the sum', () => {
    expect(worthOfAll([sold, home()], INDEX, '2025-08-01')).toEqual({ value: 605_000, estimate: '2025-Q3' });
    expect(worthOfAll([sold, car()], INDEX, '2025-03-01')).toEqual({ value: 500_100, estimate: null });
  });

  it('marks the sum with the newest quarter', () => {
    const late = home({ boughtOn: '2025-01-02' });
    const early = home({ boughtOn: '2025-01-01' });
    expect(worthOfAll([late, early], [...INDEX.slice(0, 1)], '2025-05-01').estimate).toBe('2025-Q1');
    expect(worthOfAll([early, late], INDEX, '2025-05-01').estimate).toBe('2025-Q2');
    expect(worthOfAll([], INDEX, '2025-05-01')).toEqual({ value: 0, estimate: null });
  });
});

describe('the index from Eurostat', () => {
  const body = {
    id: ['freq', 'purchase', 'unit', 'geo', 'time'],
    size: [1, 1, 1, 1, 3],
    value: { '0': 179.09, '2': 194.07 },
    dimension: { time: { category: { index: { '2023-Q2': 1, '2023-Q1': 0, '2023-Q3': 2 } } } },
  };

  it('reads quarters with a value, oldest first', () => {
    expect(houseIndexIn(body)).toEqual([
      { quarter: '2023-Q1', value: 179.09 },
      { quarter: '2023-Q3', value: 194.07 },
    ]);
  });

  it('refuses an answer that cannot be read', () => {
    expect(() => houseIndexIn(null)).toThrow();
    expect(() => houseIndexIn({ ...body, size: [2, 1, 1, 1, 3] })).toThrow();
    expect(() => houseIndexIn({ ...body, value: {} })).toThrow();
  });
});
