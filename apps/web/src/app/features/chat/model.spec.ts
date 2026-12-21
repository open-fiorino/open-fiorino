import { describe, expect, it } from 'vitest';
import {
  type Chart,
  chartBars,
  chartTable,
  paragraphs,
  period,
  sourceText,
  type Status,
  usageText,
} from './model';

const months = Array.from({ length: 12 }, (_, i) => `2026-${String(i + 1).padStart(2, '0')}`);
const chart: Chart = {
  title: 'Wydatki miesięcznie',
  months,
  series: [
    { name: '2026', values: [100, 50.5, 20, ...Array<null>(9).fill(null)] },
    { name: '2025', values: [80, 60, 10, 40, ...Array<number>(8).fill(5)] },
  ],
  through: '2026-03-19',
};

describe('chat model', () => {
  it('splits an answer into lines', () => {
    expect(paragraphs('Raz\n\n  dwa \n')).toEqual(['Raz', 'dwa']);
  });

  it('describes the period and the count of a source', () => {
    const s = { label: 'Transakcje z banku', link: '/transactions' };
    expect(period(s)).toBe('stan na dziś');
    expect(sourceText(s)).toBe('stan na dziś');
    expect(sourceText({ ...s, count: 2 })).toBe('cały okres · 2\u00a0transakcje');
    expect(period({ ...s, from: '2026-12-01', to: '2026-12-01' })).toBe('1\u00a0gru\u00a02026');
    expect(period({ ...s, from: '2026-12-01' })).toBe('od 1\u00a0gru\u00a02026');
    expect(period({ ...s, from: '2026-12-01', to: '2027-01-03' })).toBe(
      '1\u00a0gru\u00a02026 – 3\u00a0sty\u00a02027',
    );
    expect(sourceText({ ...s, from: '2026-12-01', to: '2026-12-31', count: 5 })).toBe(
      '1\u00a0gru\u00a02026 – 31\u00a0gru\u00a02026 · 5\u00a0transakcji',
    );
    expect(sourceText({ ...s, to: '2026-12-31', count: 1 })).toBe(
      'do 31\u00a0gru\u00a02026 · 1\u00a0transakcja',
    );
  });

  it('says how many questions are left today', () => {
    const s: Status = { enabled: true, model: 'x', consent: true, perDay: 30, used: 28, maxQuestion: 500 };
    expect(usageText(s)).toBe('Na dziś zostało 2\u00a0pytania z 30.');
    expect(usageText({ ...s, used: 31 })).toBe('Na dziś zostało 0\u00a0pytań z 30.');
  });

  it('draws this year beside the year before and hatches the month in progress', () => {
    const bars = chartBars(chart);
    expect(bars[0]).toEqual({ label: 'sty', name: 'styczeń 2026', value: 100, pending: false, previous: 80 });
    expect(bars[2]).toMatchObject({ value: 20, pending: true });
    expect(bars[3]).toMatchObject({ value: null, pending: false, previous: 40 });
    const alone = chartBars({ ...chart, series: [chart.series[0]] });
    expect('previous' in alone[0]).toBe(false);
  });

  it('lists the months counted so far and totals the same months of both years', () => {
    const { rows, total } = chartTable(chart);
    expect(rows.map((r) => r.month)).toEqual([
      'styczeń',
      'luty',
      'marzec (w toku, do 19\u00a0mar\u00a02026)',
    ]);
    expect(rows[1]).toMatchObject({ values: [50.5, 60], diff: -9.5 });
    expect(total).toEqual({
      month: 'Razem, styczeń – marzec',
      values: [170.5, 150],
      diff: 20.5,
      change: 20.5 / 150,
    });
  });

  it('has no rows and a plain total before the first month is counted', () => {
    const ahead: Chart = {
      ...chart,
      series: chart.series.map((x) => ({ ...x, values: Array(12).fill(null) })),
    };
    const { rows, total } = chartTable(ahead);
    expect(rows).toEqual([]);
    expect(total).toEqual({ month: 'Razem', values: [0, 0], diff: 0, change: null });
  });

  it('totals a whole year without a comparison', () => {
    const year: Chart = { title: 'x', months, series: [{ name: '2025', values: Array<number>(12).fill(1) }] };
    const { rows, total } = chartTable(year);
    expect(rows).toHaveLength(12);
    expect(rows[0].diff).toBeNull();
    expect(total).toEqual({ month: 'Razem', values: [12], diff: null, change: null });
  });

  it('totals one month against a year before without data and keeps grosze exact', () => {
    const one: Chart = {
      title: 'x',
      months,
      series: [
        { name: '2026', values: [0.1, ...Array<null>(11).fill(null)] },
        { name: '2025', values: Array<null>(12).fill(null) },
      ],
    };
    const { rows, total } = chartTable(one);
    expect(rows).toEqual([{ month: 'styczeń', values: [0.1, null], diff: null }]);
    expect(total).toEqual({ month: 'Razem, styczeń', values: [0.1, 0], diff: 0.1, change: null });
    const sums = chartTable({
      ...one,
      series: [{ name: '2026', values: [0.1, 0.2, ...Array<null>(10).fill(null)] }],
    });
    expect(sums.total.values).toEqual([0.3]);
  });
});
