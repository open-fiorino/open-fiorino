import { describe, expect, it } from 'vitest';
import {
  type FixedView,
  fromSpendingOnly,
  type MonthView,
  places,
  POOL,
  poolAfter,
  proposed,
  proposedKinds,
  type ShopKind,
  upToTen,
} from './model';

const month = (pool: number, left: number): MonthView =>
  ({
    money: { pool },
    envelopes: [{ id: 1, name: 'Jedzenie', color: 1, icon: 'shopping', left }],
    jars: [{ id: 2, name: 'Wakacje', saved: 500 }],
  }) as unknown as MonthView;

describe('proposedKinds', () => {
  const kind = (name: string, words: string[]) =>
    ({ kind: name, name, words, examples: [], envelopeId: null, fixed: false, place: null }) as ShopKind;
  const all = [kind('clothes', ['ubrania', 'odziez']), kind('children', ['dzieci']), kind('games', ['gry'])];
  it('finds kinds by whole words of the name, without Polish marks', () => {
    const of = (name: string) => proposedKinds(name, all).map((k) => k.kind);
    expect(of('Ubrania')).toEqual(['clothes']);
    expect(of('Odzież dzieci')).toEqual(['clothes', 'children']);
    expect(of('Tygrysy')).toEqual([]);
    expect(of('')).toEqual([]);
  });
});

describe('money in a month', () => {
  it('can move between the money to distribute, envelopes and jars', () => {
    const all = places(month(100, -34.5));
    expect(all.map((p) => [p.key, p.has, p.missing])).toEqual([
      [POOL, 100, 0],
      ['envelope-1', 0, 34.5],
      ['jar-2', 500, 0],
    ]);
    expect(all[1]!.color).toBe('var(--env-1)');
    expect(places(month(-20, 5))[0]).toMatchObject({ has: 0, missing: 20 });
    expect(places({ ...month(0, 5), money: null })[0]!.has).toBe(0);
  });
  it('proposes what is missing, else a hundred, never more than there is', () => {
    const [pool, food, jar] = places(month(20, -34.5));
    expect(proposed(jar!, food!)).toBe(34.5);
    expect(proposed(pool!, food!)).toBe(20);
    expect(proposed(jar!, pool!)).toBe(100);
  });
  it('is counted to a grosz while amounts are typed', () => {
    expect(poolAfter(100, [0.1, 0.2], [0.3, null])).toBe(100);
    expect(poolAfter(0, [], [10.01])).toBe(-10.01);
    expect([0, 1, 10, 10.01].map(upToTen)).toEqual([0, 10, 10, 20]);
  });
});

describe('fromSpendingOnly', () => {
  const fixed = (other: { amount: number; count: number }, items = 0) =>
    ({ other, items: Array.from({ length: items }, (_, id) => ({ id })) }) as unknown as FixedView;
  it('follows spending of the month, also when a refund brings it to zero', () => {
    expect(fromSpendingOnly(fixed({ amount: 43, count: 1 }))).toBe(true);
    expect(fromSpendingOnly(fixed({ amount: 0, count: 2 }))).toBe(true);
  });
  it('is false for an empty month and once a payment is confirmed', () => {
    expect(fromSpendingOnly(fixed({ amount: 0, count: 0 }))).toBe(false);
    expect(fromSpendingOnly(fixed({ amount: 43, count: 1 }, 1))).toBe(false);
  });
});
