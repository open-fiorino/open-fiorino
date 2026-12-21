import { describe, expect, it } from 'vitest';
import { average, byPayee, compareGroups, cushion, lastMonths, running, usualMonths } from './engine.js';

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

  it('puts spending in its places in their own order, with the usual amount and the shops', () => {
    const order = [
      { id: 'fixed', envelopeId: null, name: 'Stałe opłaty', color: 0 },
      { id: 'envelope:1', envelopeId: 1, name: 'Jedzenie', color: 1 },
      { id: 'envelope:2', envelopeId: 2, name: 'Auto', color: 3 },
      { id: 'none', envelopeId: null, name: 'Bez koperty', color: null },
      { id: 'personal', envelopeId: null, name: 'Wydatki osobiste', color: null },
    ];
    const row = (group: string, month: string, amount: number, name = 'Sklep') => ({
      group,
      month,
      amount,
      name,
      key: name.toLowerCase(),
    });
    const rows = [
      row('none', '2026-11', 100),
      row('envelope:1', '2026-11', 200, 'Lidl'),
      row('envelope:1', '2026-11', 100, 'Żabka'),
      row('envelope:1', '2026-10', 100),
      row('envelope:1', '2026-09', 200),
      row('envelope:2', '2026-10', 50),
      row('personal', '2026-11', 100, 'Tajne'),
      row('fixed', '2026-01', 100),
    ];
    const got = compareGroups(rows, order, '2026-11', ['2026-09', '2026-10']);
    expect(got.map((g) => [g.id, g.amount, g.share, g.usual])).toEqual([
      ['envelope:1', 300, 0.6, 150],
      ['envelope:2', 0, 0, 25],
      ['none', 100, 0.2, 0],
      ['personal', 100, 0.2, 0],
    ]);
    expect(got[0]!.shops.map((s) => s.name)).toEqual(['Lidl', 'Żabka']);
    expect(got.at(-1)!.shops).toEqual([]);
    expect(compareGroups(rows, order, '2026-11', [])[0]!.usual).toBeNull();
    expect(compareGroups([], order, '2026-11', [])).toEqual([]);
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
