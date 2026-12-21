import { describe, expect, it } from 'vitest';
import {
  againstPrevious,
  before,
  type Budget,
  flowSides,
  type GroupRow,
  inMonth,
  ring,
  spendingLines,
  top,
} from './model';

const group = (name: string, color: number | null, amount: number): GroupRow => ({
  id: name,
  envelopeId: null,
  name,
  color,
  amount,
  share: amount / 30,
  usual: 5,
  shops: [],
});
const budget = (o: Partial<Budget> = {}): Budget => ({
  month: '2026-02',
  day: '2026-02-03',
  income: 100,
  expenses: 30,
  saved: 70,
  spending: { current: [10, 10, 30], previous: [5, 5, 5, 40] },
  usual: 280,
  usualMonths: 3,
  balance: null,
  cushion: null,
  flow: [],
  groups: [group('Dom', 0, 10), group('Jedzenie', 1, 20), group('Auto', 3, 0)],
  jars: 0,
  payees: [],
  sources: [{ name: 'Pensja', amount: 100, count: 1 }],
  ...o,
});

describe('budget of a month', () => {
  it('goes on at the usual daily rate after today', () => {
    const l = spendingLines(budget());
    expect(l.dates).toHaveLength(28);
    expect(l.dates[27]).toBe('2026-02-28');
    expect(l.values.slice(0, 5)).toEqual([10, 10, 30, 40, 50]);
    expect(l.previous!.slice(2, 6)).toEqual([5, 40, 40, 40]);
    expect(l.ahead).toBe(true);
  });
  it('stops at today without a usual amount', () => {
    const l = spendingLines(budget({ usual: null, spending: { current: [1, 2], previous: null } }));
    expect(l).toEqual({ dates: ['2026-02-01', '2026-02-02'], values: [1, 2], previous: null, ahead: false });
    expect(spendingLines(budget({ usual: null, spending: { current: [], previous: null } })).values).toEqual(
      [],
    );
  });
  it('compares with the same day of the month before', () => {
    expect(againstPrevious(budget())).toBe(25);
    expect(againstPrevious(budget({ spending: { current: [1], previous: null } }))).toBeNull();
    expect(againstPrevious(budget({ spending: { current: [], previous: [3] } }))).toBeNaN();
  });
  it('joins the small ones', () => {
    const rows = [5, 4, 3, 2.1, 0.2].map((amount, i) => ({ name: `k${i}`, amount }));
    expect(top(rows, 2)).toEqual([
      { name: 'k0', value: 5 },
      { name: 'k1', value: 4 },
      { name: 'Pozostałe', value: 5.3 },
    ]);
    expect(top(rows, 4)).toHaveLength(5);
  });
  it('balances both sides of the flow', () => {
    const kept = flowSides(budget({ income: 120, saved: 90 }));
    expect(kept.sources).toEqual([
      { name: 'Pensja', value: 100 },
      { name: 'Inne wpływy', value: 20 },
    ]);
    expect(kept.uses.at(-1)).toEqual({ name: 'Odłożone', value: 90, kept: true });
    const short = flowSides(budget({ income: 100, saved: -5 }));
    expect(short.sources.at(-1)).toEqual({ name: 'Z oszczędności', value: 5 });
    expect(short.uses.map((u) => u.name)).toEqual(['Jedzenie', 'Dom']);
  });
  it('has at most eight envelopes in the ring, in their own order, and the smallest together', () => {
    const many = Array.from({ length: 12 }, (_, i) => group(`k${i}`, i % 8, i + 1));
    const slices = ring([...many, group('Bez koperty', null, 3)]);
    expect(slices.map((s) => s.key)).toEqual([
      'k4',
      'k5',
      'k6',
      'k7',
      'k8',
      'k9',
      'k10',
      'k11',
      'Bez koperty',
      'rest',
    ]);
    expect(slices[0]!.color).toBe('var(--env-4)');
    expect(slices.at(-1)!.share).toBeCloseTo((1 + 2 + 3 + 4) / 30);
    expect(slices.at(-2)!.color).toBe('var(--context)');
    expect(ring(budget().groups).map((s) => s.key)).toEqual(['Dom', 'Jedzenie']);
  });
  it('knows its months', () => {
    expect(inMonth('2026-12')).toBe('w grudniu');
    expect(inMonth('2026-09')).toBe('we wrześniu');
    expect(before('2026-01')).toBe('2025-12');
  });
});
