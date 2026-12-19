import { describe, expect, it } from 'vitest';
import { monthChart, type MonthRow, monthSums } from './months.js';

const rows: MonthRow[] = [
  { month: '2025-01', expenses: 100, income: 1000, count: 2 },
  { month: '2025-12', expenses: 50.1, income: 0, count: 1 },
  { month: '2026-01', expenses: 120.5, income: 900, count: 3 },
  { month: '2026-03', expenses: 0.1 + 0.2, income: 0, count: 1 },
];

describe('monthSums', () => {
  it('sums this year beside the same months of the year before, with nothing for months ahead', () => {
    const s = monthSums(rows, 2026, 'expense', true, '2026-03-19');
    expect(s.months).toHaveLength(12);
    expect(s.months[0]).toEqual({ month: '2026-01', value: 120.5, previous: 100 });
    expect(s.months[1]).toEqual({ month: '2026-02', value: 0, previous: 0 });
    expect(s.months[2].value).toBe(0.3);
    expect(s.months[3]).toEqual({ month: '2026-04', value: null, previous: 0 });
    expect(s.months[11].previous).toBe(50.1);
    expect(s).toMatchObject({ total: 120.8, previousTotal: 150.1, through: '2026-03-19', transactions: 4 });
  });

  it('counts income when asked and leaves out a year before without any transaction', () => {
    const s = monthSums(rows.slice(2), 2026, 'income', true, '2026-12-01');
    expect(s.months[0]).toEqual({ month: '2026-01', value: 900, previous: null });
    expect(s.previousTotal).toBeNull();
  });

  it('leaves out a year before with only transfers', () => {
    const transfers = [{ month: '2025-02', expenses: 0, income: 0, count: 4 }, ...rows.slice(2)];
    expect(monthSums(transfers, 2026, 'expense', true, '2026-12-01').previousTotal).toBeNull();
  });

  it('gives a finished year in full and no comparison when not asked for', () => {
    const s = monthSums(rows, 2025, 'expense', false, '2026-03-19');
    expect(s.months.every((m) => m.value !== null && m.previous === null)).toBe(true);
    expect(s).toMatchObject({ total: 150.1, previousTotal: null, through: null });
  });
});

describe('monthChart', () => {
  it('draws nothing for a year that has not started yet', () => {
    expect(monthChart(monthSums(rows, 2027, 'expense', true, '2026-12-31'))).toBeUndefined();
  });

  it('draws this year first and the year before second, named by the year', () => {
    const c = monthChart(monthSums(rows, 2026, 'expense', true, '2026-03-19'), 'restauracje')!;
    expect(c.title).toBe('Wydatki miesięcznie: „restauracje”');
    expect(c.series.map((x) => x.name)).toEqual(['2026', '2025']);
    expect(c.series[0].values.slice(0, 4)).toEqual([120.5, 0, 0.3, null]);
    expect(c.through).toBe('2026-03-19');
  });

  it('has one series when the year before is unknown', () => {
    const c = monthChart(monthSums(rows, 2025, 'income', false, '2026-03-19'))!;
    expect(c.title).toBe('Wpływy miesięcznie');
    expect(c.series).toHaveLength(1);
    expect(c.through).toBeUndefined();
  });
});
