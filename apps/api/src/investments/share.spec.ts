import { describe, expect, it } from 'vitest';
import {
  bestMonth,
  type CardSeries,
  gainLine,
  marketLines,
  startOf,
  thin,
  timeWeightedLine,
  yearOf,
} from './share.js';

interface Day {
  value: number;
  buy?: number;
  /** Money from sales and dividends. */
  out?: number;
  index?: number | null;
  date?: string;
}

function series(days: Day[]): CardSeries {
  let bought = 0;
  let out = 0;
  const rows = days.map((d) => ({ bought: (bought += d.buy ?? 0), out: (out += d.out ?? 0) }));
  return {
    dates: days.map((d, i) => d.date ?? `2026-01-${String(i + 1).padStart(2, '0')}`),
    value: days.map((d) => d.value),
    cost: rows.map((r) => r.bought),
    realized: days.map(() => 0),
    income: rows.map((r) => r.out),
    bought: rows.map((r) => r.bought),
    stated: days.map(() => 0),
    market: { index: days.map((d) => d.index ?? null) },
  };
}

describe('time-weighted line', () => {
  it('matches the worked example of the Portfolio Performance manual', () => {
    const s = series([
      { value: 177.94, buy: 177.94 },
      { value: 160.26 },
      { value: 264.57, buy: 84 },
      { value: 426.82, buy: 67 },
    ]);
    const line = timeWeightedLine(s, 0);
    expect(line[0]).toBe(0);
    expect(line.at(-1)).toBeCloseTo(0.2558, 3);
  });

  it('matches a CFA preparation example: 8.7% a year', () => {
    const s = series([
      { value: 200, buy: 200 },
      { value: 220, out: 3 },
      { value: 440, buy: 220 },
      { value: 460, out: 6 },
    ]);
    expect(Math.sqrt(1 + timeWeightedLine(s, 0).at(-1)!) - 1).toBeCloseTo(0.087, 3);
  });

  it('does not move with payments', () => {
    const late = series([{ value: 100, buy: 100 }, { value: 110 }, { value: 10_110, buy: 10_000 }]);
    expect(timeWeightedLine(late, 0).at(-1)).toBeCloseTo(0.1, 10);
  });

  it('shows a loss with its sign', () => {
    const s = series([{ value: 1000, buy: 1000 }, { value: 900 }, { value: 750 }]);
    expect(timeWeightedLine(s, 0)).toEqual([0, expect.closeTo(-0.1, 10), expect.closeTo(-0.25, 10)]);
    expect(gainLine(s, 0)).toEqual([0, -100, -250]);
  });

  it('starts a stretch from the close of its first day', () => {
    const s = series([{ value: 100, buy: 100 }, { value: 200 }, { value: 220 }]);
    expect(timeWeightedLine(s, 1)).toEqual([0, expect.closeTo(0.1, 10)]);
    expect(gainLine(s, 1)).toEqual([0, 20]);
  });

  it('copes with a history of one day', () => {
    const s = series([{ value: 100, buy: 100 }]);
    expect(timeWeightedLine(s, 0)).toEqual([0]);
    expect(gainLine(s, 0)).toEqual([0]);
    expect(bestMonth(s.dates, [0])).toEqual({ month: '2026-01', rate: 0 });
  });

  it('is empty without any day', () => {
    const s = series([]);
    expect(timeWeightedLine(s, 0)).toEqual([]);
    expect(bestMonth([], [])).toBeNull();
  });
});

describe('market', () => {
  const fund = series([
    { value: 100, buy: 100, index: 10 },
    { value: 120, index: 12 },
    { value: 180, buy: 60, index: 12 },
    { value: 270, index: 18 },
  ]);

  it('is the portfolio itself when it holds only that fund', () => {
    const m = marketLines(fund, 0)!;
    expect(m.line.at(-1)).toBeCloseTo(timeWeightedLine(fund, 0).at(-1)!, 10);
    m.gain.forEach((x, i) => expect(x).toBeCloseTo(gainLine(fund, 0)[i]!, 10));
  });

  it('is missing without quotes at the start', () => {
    expect(marketLines(series([{ value: 1, buy: 1 }, { value: 2 }]), 0)).toBeNull();
    expect(marketLines({ ...fund, market: null }, 0)).toBeNull();
    expect(marketLines({ ...fund, market: { index: null } }, 0)).toBeNull();
  });

  it('keeps the last price over a day without a quote', () => {
    const s = series([
      { value: 100, buy: 100, index: 10 },
      { value: 100, index: null },
      { value: 110, index: 11 },
    ]);
    expect(marketLines(s, 0)!.line).toEqual([0, 0, expect.closeTo(0.1, 10)]);
  });
});

describe('best month', () => {
  it('links the months, each from the close of the one before', () => {
    const dates = ['2026-01-30', '2026-01-31', '2026-02-27', '2026-03-31'];
    // Growth: 1.1 at the end of January, 0.99 in February (−10%), 1.188 in March (+20%).
    expect(bestMonth(dates, [0.05, 0.1, -0.01, 0.188])).toEqual({
      month: '2026-03',
      rate: expect.closeTo(0.2, 10),
    });
  });

  it('is the least loss when every month lost', () => {
    expect(bestMonth(['2026-01-31', '2026-02-28'], [-0.1, -0.19])).toEqual({
      month: '2026-01',
      rate: expect.closeTo(-0.1, 10),
    });
  });
});

describe('stretch and points', () => {
  it('starts on the first day at or after the given one', () => {
    expect(startOf(['2026-01-01', '2026-01-05', '2026-01-09'], '2026-01-04')).toBe(1);
    expect(startOf(['2026-01-01'], undefined)).toBe(0);
    expect(startOf(['2026-01-01'], '2027-01-01')).toBe(0);
  });

  it('keeps the first and last point of a long line', () => {
    expect(thin(3, 260)).toEqual([0, 1, 2]);
    const kept = thin(1000, 5);
    expect(kept).toEqual([0, 250, 500, 749, 999]);
  });
});

describe('year card', () => {
  const days = (rows: [string, number, number?][]) => {
    const s = series(rows.map(([date, value, buy]) => ({ date, value, buy })));
    return { ...s, trades: rows.filter((r) => r[2]).map(([date]) => ({ date, type: 'buy' })) };
  };

  it('counts each month from the close of the month before and the year from the close of the year before', () => {
    const s = days([
      ['2025-12-31', 100, 100],
      ['2026-01-31', 110],
      ['2026-02-28', 99],
      ['2026-03-31', 199, 100],
    ]);
    const y = yearOf(s, '2026')!;
    expect(y.from).toBe('2026-01-31');
    expect(y.to).toBe('2026-03-31');
    expect(y.months.map((m) => m.month)).toEqual(['2026-01', '2026-02', '2026-03']);
    expect(y.months[0]!.rate).toBeCloseTo(0.1, 9);
    expect(y.months[1]!.rate).toBeCloseTo(-0.1, 9);
    expect(y.months[2]!.rate).toBeCloseTo(0, 9);
    expect(y.rate).toBeCloseTo(1.1 * 0.9 - 1, 9);
    expect(y.months.map((m) => m.gain)).toEqual([10, -11, 0]);
    expect(y.gain).toBe(-1);
    expect(y.bought).toBe(1);
  });

  it('keeps only the months a year in progress has', () => {
    const s = days([
      ['2026-11-30', 100, 100],
      ['2026-12-01', 105],
      ['2026-12-25', 104],
    ]);
    const y = yearOf(s, '2026')!;
    expect(y.months.map((m) => m.month)).toEqual(['2026-11', '2026-12']);
    expect(y.from).toBe('2026-11-30');
    expect(y.to).toBe('2026-12-25');
    expect(y.months[0]!.rate).toBeCloseTo(0, 9);
    expect(y.rate).toBeCloseTo(0.04, 9);
    expect(y.bought).toBe(1);
  });

  it('counts a year with losses only as losses', () => {
    const s = days([
      ['2025-12-31', 100, 100],
      ['2026-01-31', 90],
      ['2026-02-28', 81],
    ]);
    const y = yearOf(s, '2026')!;
    expect(y.months.every((m) => m.rate < 0 && m.gain < 0)).toBe(true);
    expect(y.rate).toBeCloseTo(-0.19, 9);
    expect(y.gain).toBe(-19);
    expect(y.bought).toBe(0);
  });

  it('has nothing for a year without days', () => {
    expect(yearOf(days([['2026-01-02', 100, 100]]), '2024')).toBeNull();
  });
});
