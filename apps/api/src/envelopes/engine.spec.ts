import { describe, expect, it } from 'vitest';
import { addMonths, guessGroup, monthRange, movePlan, propose, summarize } from './engine.js';

describe('months', () => {
  it('moves across years', () => {
    expect(addMonths('2026-12', 1)).toBe('2027-01');
    expect(addMonths('2026-01', -1)).toBe('2025-12');
    expect(addMonths('2026-03', -3)).toBe('2025-12');
  });

  it('knows the last day, also in February of a leap year', () => {
    expect(monthRange('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' });
    expect(monthRange('2028-02')).toEqual({ from: '2028-02-01', to: '2028-02-29' });
    expect(monthRange('2026-11')).toEqual({ from: '2026-11-01', to: '2026-11-30' });
  });
});

describe('summarize', () => {
  it('adds spending in envelopes and outside them up to the month expenses', () => {
    const { envelopes, totals } = summarize(
      [
        { id: 1, plan: 1000, spent: 400.1 },
        { id: 2, plan: 100, spent: 150.2 },
      ],
      49.7,
    );
    expect(envelopes.map((e) => [e.left, e.over])).toEqual([
      [599.9, false],
      [-50.2, true],
    ]);
    expect(totals).toEqual({
      plan: 1100,
      spent: 550.3,
      left: 549.7,
      unassigned: 49.7,
      personal: 0,
      expenses: 600,
      over: 1,
    });
  });

  it('counts purchases hidden from the member in the month expenses, never in an envelope', () => {
    const { envelopes, totals } = summarize([{ id: 1, plan: 1000, spent: 400 }], 0, 389);
    expect(envelopes[0].left).toBe(600);
    expect(totals).toMatchObject({ spent: 400, personal: 389, expenses: 789 });
  });

  it('an envelope spent exactly to zero is not over', () => {
    expect(summarize([{ id: 1, plan: 0.3, spent: 0.1 + 0.2 }], 0).envelopes[0]).toMatchObject({
      left: 0,
      over: false,
    });
  });
});

describe('movePlan', () => {
  const food = { id: 1, plan: 800, spent: 900 };
  const fun = { id: 2, plan: 300, spent: 100 };

  it('keeps the total plan', () => {
    const r = movePlan(fun, food, 100);
    expect(r).toEqual({ from: 200, to: 900 });
    if ('from' in r) expect(r.from + r.to).toBe(fun.plan + food.plan);
  });

  it('gives at most what is left in the source', () => {
    expect(movePlan(fun, food, 200)).toEqual({ from: 100, to: 1000 });
    expect(movePlan(fun, food, 200.01)).toEqual({ error: 'W tej kopercie zostało tylko 200,00 zł.' });
    expect(movePlan(food, fun, 1)).toEqual({ error: 'W tej kopercie nic nie zostało.' });
  });

  it('refuses nothing and the same envelope', () => {
    expect(movePlan(fun, food, 0)).toHaveProperty('error');
    expect(movePlan(fun, fun, 10)).toHaveProperty('error');
  });
});

describe('propose', () => {
  it('plans the 3-month average rounded up to 10 zł, biggest first', () => {
    const r = propose(
      [
        { categoryId: 1, name: 'Restauracje', spent: 301 },
        { categoryId: 2, name: 'Jedzenie i zakupy', spent: 3000 },
        { categoryId: 3, name: 'Inne', spent: 0 },
      ],
      3,
    );
    expect(r).toEqual([
      { categoryId: 2, name: 'Jedzenie i zakupy', group: 'daily', average: 1000, plan: 1000 },
      { categoryId: 1, name: 'Restauracje', group: 'daily', average: 100.33, plan: 110 },
    ]);
  });

  it('guesses the group from the name', () => {
    expect(guessGroup('Mieszkanie i rachunki')).toBe('fixed');
    expect(guessGroup('Subskrypcje')).toBe('fixed');
    expect(guessGroup('Prezenty')).toBe('seasonal');
    expect(guessGroup('Transport')).toBe('daily');
  });
});
