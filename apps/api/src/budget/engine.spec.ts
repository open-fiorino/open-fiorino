import { describe, expect, it } from 'vitest';
import { average, byPayee, compareCategories, cushion, lastMonths, running, usualMonths } from './engine.js';

const flow = [
  { month: '2026-08', income: 100, expenses: 999 },
  { month: '2026-09', income: 100, expenses: 60 },
  { month: '2026-11', income: 0.3, expenses: 0.1 },
];

describe('household budget of a month', () => {
  it('adds spending up day by day, to the last known day or the end of the month', () => {
    const days = [
      { date: '2026-02-01', expenses: 0.1 },
      { date: '2026-02-03', expenses: 0.2 },
      { date: '2026-02-03', expenses: 5 },
    ];
    expect(running(days, '2026-02', '2026-02-04')).toEqual([0.1, 0.1, 5.3, 5.3]);
    expect(running(days, '2026-02')).toHaveLength(28);
    expect(running([], '2026-02', '2026-03-10')).toHaveLength(28);
  });

  it('keeps months without transactions empty', () => {
    expect(lastMonths(flow, '2026-11', 3)).toEqual([
      { month: '2026-09', income: 100, expenses: 60, saved: 40 },
      { month: '2026-10', income: null, expenses: null, saved: null },
      { month: '2026-11', income: 0.3, expenses: 0.1, saved: 0.2 },
    ]);
  });

  it('takes the usual spending from the known months of the last three', () => {
    expect(usualMonths(flow, '2026-11').map((m) => m.month)).toEqual(['2026-08', '2026-09']);
    expect(average([0.1, 0.2])).toBe(0.15);
    expect(average([])).toBeNull();
  });

  it('says for how many months the money lasts', () => {
    expect(cushion(10_000, 3000)).toBe(3.3);
    expect(cushion(-5, 3000)).toBe(0);
    expect(cushion(null, 3000)).toBeNull();
    expect(cushion(100, null)).toBeNull();
    expect(cushion(100, 0)).toBeNull();
  });

  it('compares categories with their average, gone ones included', () => {
    const row = (id: number | null, name: string, month: string, amount: number) => ({
      id,
      name,
      month,
      amount,
    });
    const rows = [
      row(1, 'Jedzenie', '2026-11', 300),
      row(1, 'Jedzenie', '2026-10', 100),
      row(1, 'Jedzenie', '2026-09', 200),
      row(2, 'Auto', '2026-10', 50),
      row(3, 'Dom', '2026-10', 50),
      row(null, 'Bez kategorii', '2026-11', 20),
      row(4, 'Stare', '2026-01', 20),
    ];
    expect(compareCategories(rows, '2026-11', ['2026-09', '2026-10'])).toEqual([
      { id: 1, name: 'Jedzenie', amount: 300, usual: 150 },
      { id: null, name: 'Bez kategorii', amount: 20, usual: 0 },
      { id: 2, name: 'Auto', amount: 0, usual: 25 },
      { id: 3, name: 'Dom', amount: 0, usual: 25 },
    ]);
    expect(compareCategories(rows, '2026-11', [])[0]!.usual).toBeNull();
  });

  it('sums one shop under its shortest name', () => {
    expect(
      byPayee([
        { name: 'BIEDRONKA 1234 WARSZAWA', key: 'biedronka', amount: 0.1 },
        { name: 'BIEDRONKA', key: 'biedronka', amount: 0.2 },
        { name: 'BIEDRONKA 5', key: 'biedronka', amount: 1 },
        { name: 'Żabka', key: 'zabka', amount: 5 },
        { name: 'Apteka', key: 'apteka', amount: 5 },
      ]),
    ).toEqual([
      { name: 'Apteka', amount: 5, count: 1 },
      { name: 'Żabka', amount: 5, count: 1 },
      { name: 'BIEDRONKA', amount: 1.3, count: 3 },
    ]);
  });
});
