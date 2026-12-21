import { describe, expect, it } from 'vitest';
import { weekday } from '../../ui';
import { arrange, type CardDef, type Dashboard, move, todos, toLayout } from './model';

const base = (
  todo: Partial<Dashboard['todo']>,
  budget: Dashboard['methods']['budget'] = 'envelopes',
  envelopes = 0,
): Dashboard =>
  ({
    budget: { month: '2026-12', envelopes },
    methods: { budget },
    todo: { uncategorized: 0, noEnvelope: 0, noPrices: [], ...todo },
  }) as Dashboard;

describe('todos', () => {
  it('is empty when there is nothing to do', () => {
    expect(todos(base({}))).toEqual([]);
  });

  it('links each item to the screen with the same count', () => {
    const list = todos(base({ uncategorized: 3, noEnvelope: 1, noPrices: ['AAA', 'BBB'] }));
    expect(list.map((t) => t.text)).toEqual(['3\u00a0wydatki bez kategorii', 'Bez aktualnych cen: AAA, BBB']);
    expect(list.map((t) => t.write)).toEqual([true, true]);
    expect(list[0]!.query).toEqual({ category: 'none', kind: 'expense' });
  });

  it('with envelopes asks for the envelope of a shop instead of the category of each purchase', () => {
    const list = todos(base({ uncategorized: 3, noEnvelope: 4 }, 'envelopes', 7));
    expect(list).toHaveLength(1);
    expect(list[0]).toMatchObject({ link: '/envelopes', query: { loose: '1' }, write: true });
    expect(list[0]!.text).toContain('4\u00a0wydatki');
  });

  it('uses the many form from five', () => {
    expect(todos(base({ uncategorized: 12 }))[0].text).toBe('12\u00a0wydatków bez kategorii');
  });

  it('skips expenses without an envelope when 50/30/20 is on', () => {
    expect(todos(base({ noEnvelope: 2 }, '503020', 7))).toEqual([]);
  });
});

describe('weekday', () => {
  it('names the day', () => {
    expect(weekday('2026-12-22')).toBe('wtorek, 22 grudnia');
  });
});

describe('arrange', () => {
  const cards: CardDef[] = [
    { id: 'a', label: 'A', visible: true },
    { id: 'b', label: 'B', feature: 'loans', visible: true },
    { id: 'c', label: 'C', visible: false },
  ];
  const ids = (p: ReturnType<typeof arrange>) => p.map((x) => `${x.card.id}${x.shown ? '' : '-'}`);

  it('keeps the default order and visibility without a saved layout', () => {
    expect(ids(arrange(cards, null))).toEqual(['a', 'b', 'c-']);
  });

  it('follows the saved order and puts a new card last, as visible as by default', () => {
    expect(ids(arrange(cards, { order: ['b', 'a'], hidden: ['a'] }))).toEqual(['b', 'a-', 'c-']);
  });

  it('skips cards of a switched off pillar when moving and keeps them in the saved order', () => {
    const placed = arrange(cards, null);
    const moved = move(placed, 'c', -1, (c) => c.feature !== 'loans');
    expect(ids(moved)).toEqual(['c-', 'b', 'a']);
    expect(toLayout(moved)).toEqual({ order: ['c', 'b', 'a'], hidden: ['c'] });
  });

  it('does not move past either end', () => {
    const placed = arrange(cards, null);
    expect(move(placed, 'a', -1, () => true)).toBe(placed);
    expect(move(placed, 'c', 1, () => true)).toBe(placed);
  });
});
