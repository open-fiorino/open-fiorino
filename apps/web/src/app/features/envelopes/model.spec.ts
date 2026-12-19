import { describe, expect, it } from 'vitest';
import { byGroup, type EnvelopeView, level, suggestedMove } from './model';

const env = (o: Partial<EnvelopeView>): EnvelopeView => ({
  id: 1,
  name: 'Jedzenie',
  group: 'daily',
  categories: [],
  plan: 100,
  spent: 0,
  left: 100,
  over: false,
  count: 0,
  userId: null,
  person: null,
  ...o,
});

describe('envelopes model', () => {
  it('groups in a fixed order and adds up to the grosz', () => {
    const g = byGroup([
      env({ id: 1, group: 'daily', plan: 0.1, spent: 0.2 }),
      env({ id: 2, group: 'fixed', plan: 900 }),
      env({ id: 3, group: 'daily', plan: 0.2, spent: 0.1 }),
    ]);
    expect(g.map((x) => [x.label, x.items.length, x.plan, x.spent])).toEqual([
      ['Stałe', 1, 900, 0],
      ['Codzienne', 2, 0.3, 0.3],
    ]);
  });

  it('shows the share left, nothing when there is no plan', () => {
    expect(level({ plan: 200, left: 50 })).toBe(0.25);
    expect(level({ plan: 0, left: 0 })).toBe(0);
  });

  it('suggests covering the overspend from what the source has left', () => {
    const over = env({ id: 1, left: -80, over: true });
    expect(suggestedMove(over, env({ id: 2, left: 50 }))).toBe(50);
    expect(suggestedMove(over, env({ id: 2, left: 500 }))).toBe(80);
    expect(suggestedMove(over, env({ id: 2, left: 0 }))).toBeNull();
    expect(suggestedMove(env({ id: 1 }), env({ id: 2 }))).toBeNull();
  });
});
