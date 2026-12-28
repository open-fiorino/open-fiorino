import { describe, expect, it } from 'vitest';
import type { NetPoint } from './engine.js';
import { wealthCard, wealthKind } from './share.js';

/** Points at the end of last year and of each month since: bank, investments and debt, in zloty. */
const year = (rows: [bank: number | null, investments: number, debt: number][], first = 0): NetPoint[] =>
  rows.map(([bank, investments, debt], i) => {
    const m = first + i;
    const date = m === 0 ? '2025-12-31' : `2026-${String(m).padStart(2, '0')}-28`;
    const total = bank === null ? null : bank + investments;
    return {
      date,
      bank,
      deposits: 0,
      investments,
      total,
      things: 0,
      debt,
      net: total === null ? null : total - debt,
    };
  });

describe('wealthKind', () => {
  it('tells the change of net wealth when it was well above zero at the start', () => {
    expect(
      wealthKind(
        year([
          [50_000, 50_000, 30_000],
          [52_000, 51_000, 29_000],
        ]),
      ),
    ).toBe('net');
  });

  it('tells the loans gone when net wealth was below zero or a sliver of what is owned', () => {
    expect(
      wealthKind(
        year([
          [20_000, 0, 300_000],
          [21_000, 0, 298_000],
        ]),
      ),
    ).toBe('loan');
    expect(
      wealthKind(
        year([
          [100_000, 0, 95_000],
          [101_000, 0, 94_000],
        ]),
      ),
    ).toBe('loan');
  });

  it('has nothing to tell without a sensible percent and without a loan', () => {
    expect(
      wealthKind(
        year([
          [0, 0, 0],
          [5_000, 0, 0],
        ]),
      ),
    ).toBeNull();
    expect(
      wealthKind(
        year([
          [-200, 0, 0],
          [800, 0, 0],
        ]),
      ),
    ).toBeNull();
    expect(
      wealthKind(
        year([
          [null, 0, 0],
          [null, 0, 0],
        ]),
      ),
    ).toBeNull();
    expect(wealthKind(year([[50_000, 0, 0]]))).toBeNull();
  });
});

describe('wealthCard', () => {
  it('counts the change from the end of last year as Reports do, month by month', () => {
    const card = wealthCard(
      year([
        [40_000, 60_000, 50_000],
        [41_000, 61_000, 49_500],
        [42_000, 63_000, 49_000],
      ]),
    )!;
    expect(card).toMatchObject({
      kind: 'net',
      start: '2025-12-31',
      end: '2026-02-28',
      change: 0.12,
      invested: 0.6,
      perHundred: 46.67,
      loans: true,
      amounts: { change: 6_000, base: 50_000, total: 105_000, debt: 49_000 },
    });
    expect(card.months.slice(0, 3)).toEqual([0.05, 0.12, null]);
    expect(card.months).toHaveLength(12);
    expect(card.amounts.months.slice(0, 2)).toEqual([2_500, 6_000]);
  });

  it('goes below zero when net wealth crosses it', () => {
    const card = wealthCard(
      year([
        [60_000, 0, 50_000],
        [30_000, 0, 49_000],
        [40_000, 0, 48_000],
      ]),
    )!;
    expect(card.kind).toBe('net');
    expect(card.months.slice(0, 2)).toEqual([-2.9, -1.8]);
    expect(card.change).toBe(-1.8);
    expect(card.amounts.change).toBe(-18_000);
  });

  it('shows how much of the loans is gone while net wealth is below zero, also as it crosses zero', () => {
    const card = wealthCard(
      year([
        [20_000, 5_000, 200_000],
        [30_000, 5_000, 190_000],
        [210_000, 5_000, 180_000],
      ]),
    )!;
    expect(card).toMatchObject({ kind: 'loan', change: 0.1, amounts: { change: 20_000, base: 200_000 } });
    expect(card.months.slice(0, 2)).toEqual([0.05, 0.1]);
  });

  it('leaves the loan out without loans', () => {
    const card = wealthCard(
      year([
        [30_000, 10_000, 0],
        [31_000, 11_000, 0],
      ]),
    )!;
    expect(card).toMatchObject({
      kind: 'net',
      change: 0.05,
      perHundred: null,
      loans: false,
      invested: 0.2619,
    });
  });

  it('starts at the first month with every balance known when there is no history before this year', () => {
    const card = wealthCard(
      year([
        [null, 0, 0],
        [null, 0, 0],
        [10_000, 0, 0],
        [11_000, 0, 0],
        [12_500, 0, 0],
      ]),
    )!;
    expect(card.start).toBe('2026-02-28');
    expect(card.months.slice(0, 4)).toEqual([null, null, 0.1, 0.25]);
    expect(card.change).toBe(0.25);
  });

  it('has no share of savings below zero', () => {
    expect(
      wealthCard(
        year([
          [-1_000, 30_000, 0],
          [-500, 30_000, 0],
        ]),
      )!.invested,
    ).toBeNull();
  });
});
