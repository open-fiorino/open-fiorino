import { describe, expect, it } from 'vitest';
import { type Dashboard, todos, weekday } from './model';

const base = (todo: Partial<Dashboard['todo']>): Dashboard =>
  ({
    budget: { month: '2026-12', from: '2026-12-01', to: '2026-12-31' },
    todo: { uncategorized: 0, noEnvelope: 0, noPrices: [], oldStatements: [], ...todo },
  }) as Dashboard;

describe('todos', () => {
  it('is empty when there is nothing to do', () => {
    expect(todos(base({}))).toEqual([]);
  });

  it('links each item to the screen with the same count', () => {
    const list = todos(
      base({
        uncategorized: 3,
        noEnvelope: 1,
        noPrices: ['AAA', 'BBB'],
        oldStatements: [{ id: 1, name: 'Konto Ola', lastDate: '2026-10-02', days: 81 }],
      }),
    );
    expect(list.map((t) => t.text)).toEqual([
      '3\u00a0wydatki bez kategorii',
      '1\u00a0wydatek poza kopertami w miesiącu grudzień 2026',
      'Bez aktualnych cen: AAA, BBB',
      'Wyciąg z konta Konto Ola kończy się 2 października 2026',
    ]);
    expect(list[0].query).toEqual({ category: 'none', kind: 'expense' });
    expect(list[1].query).toEqual({
      from: '2026-12-01',
      to: '2026-12-31',
      kind: 'expense',
      envelope: 'none',
    });
  });

  it('uses the many form from five', () => {
    expect(todos(base({ uncategorized: 12 }))[0].text).toBe('12\u00a0wydatków bez kategorii');
  });
});

describe('weekday', () => {
  it('names the day', () => {
    expect(weekday('2026-12-22')).toBe('wtorek, 22 grudnia');
  });
});
