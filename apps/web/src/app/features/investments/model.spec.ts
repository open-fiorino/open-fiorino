import { describe, expect, it } from 'vitest';
import {
  bondEarly,
  bondGap,
  bondRate,
  byYear,
  lasting,
  markerOf,
  openShareAt,
  profitAt,
  rangeStart,
  wrapperLabel,
  type Series,
  flowOf,
  operationIcon,
  operationName,
} from './model';

const series: Series = {
  real: false,
  currency: 'PLN',
  dates: ['2024-06-28', '2024-12-31', '2025-01-02', '2025-06-30'],
  value: [100, 90, 150, 60],
  cost: [100, 100, 100, 50],
  realized: [0, 0, 0, 25],
  income: [0, 5, 5, 5],
  bought: [100, 100, 100, 100],
  stated: [0, 0, 0, 0],
  level: null,
  trades: [],
  periods: { total: [], open: [] },
  market: null,
  estimated: [],
  cash: null,
  paid: null,
  flows: [],
  unpaid: [],
};

describe('investment model', () => {
  it('counts the result with and without closed trades', () => {
    expect(profitAt(series, 3, 'total')).toBe(40);
    expect(profitAt(series, 3, 'open')).toBe(10);
    expect(openShareAt(series, 3)).toBe(0.2);
  });
  it('finds the start of a range', () => {
    expect(rangeStart(series.dates, 'all')).toBe(0);
    expect(rangeStart(series.dates, 'ytd')).toBe(1);
    expect(rangeStart(series.dates, '6m')).toBe(1);
  });
  it('sums up years, newest first', () => {
    expect(byYear(series, 'total').map((r) => [r.year, r.profit, r.change])).toEqual([
      ['2025', 40, 45],
      ['2024', -5, -5],
    ]);
  });
  it('names durations', () => {
    expect(lasting('2024-01-01', '2024-01-05')).toBe('5 dni');
    expect(lasting('2020-01-01', '2024-04-01')).toBe('4 lata i 3 miesiące');
  });
  it('gives no share of profit without money put in', () => {
    expect(openShareAt({ ...series, cost: [0, 0, 0, 0] }, 3)).toBe(0);
  });

  it('starts every range at the first date on or after its edge', () => {
    const dates = [
      '2020-06-30',
      '2021-06-30',
      '2025-06-30',
      '2025-12-31',
      '2026-01-02',
      '2026-05-31',
      '2026-06-30',
    ];
    expect(rangeStart([], '1y')).toBe(0);
    expect(rangeStart(dates, '1m')).toBe(5);
    expect(rangeStart(dates, '6m')).toBe(3);
    expect(rangeStart(dates, 'ytd')).toBe(3);
    expect(rangeStart(dates, '1y')).toBe(2);
    expect(rangeStart(dates, '5y')).toBe(1);
    expect(rangeStart(['2026-06-30'], '1m')).toBe(0);
    expect(rangeStart(['2025-12-28', '2025-12-29', '2026-01-04', '2026-01-05'], '7d')).toBe(1);
  });

  it('keeps a month back from the end of a month inside the month before', () => {
    expect(rangeStart(['2026-02-28', '2026-03-01', '2026-03-31'], '1m')).toBe(0);
    expect(rangeStart(['2026-02-27', '2026-02-28', '2026-08-31'], '6m')).toBe(1);
    expect(rangeStart(['2027-02-28', '2027-03-01', '2028-02-29'], '1y')).toBe(0);
  });

  it('describes a trade on the chart', () => {
    const buy = {
      date: '2026-03-02',
      type: 'buy' as const,
      symbol: 'ABC',
      quantity: 1.5,
      amount: 1234.4,
      result: null,
    };
    expect(markerOf(buy, true)).toEqual({
      date: '2026-03-02',
      kind: 'buy',
      amount: 1234.4,
      name: 'ABC',
      quantity: 1.5,
      currency: 'PLN',
      text: 'Zakup: 1,5\u00a0szt. ABC za 1\u00a0234\u00a0zł',
    });
    const sell = { ...buy, type: 'sell' as const, result: -20.6 };
    expect(markerOf(sell, false, 'USD').text).toBe(
      'Sprzedaż: 1,5\u00a0szt. za 1\u00a0234\u00a0USD, wynik −21\u00a0USD',
    );
  });

  it('tells a redemption from a sale and a deposit from a withdrawal', () => {
    expect(operationName({ type: 'sell', redemption: true })).toBe('Wykup');
    expect(operationIcon({ type: 'sell', redemption: true })).toBe('redemption');
    expect([operationIcon({ type: 'buy' }), operationIcon({ type: 'sell' })]).toEqual(['buy', 'sell']);
    expect(flowOf({ date: '2026-03-02', amount: 500 })).toMatchObject({ kind: 'in', amount: 500 });
    expect(flowOf({ date: '2026-03-02', amount: -500 }, 'USD')).toMatchObject({
      kind: 'out',
      currency: 'USD',
    });
  });

  it('names wrappers and falls back to the raw value', () => {
    expect(wrapperLabel('ikze')).toBe('IKZE');
    expect(wrapperLabel('other' as never)).toBe('other');
  });

  it('names durations of months and whole years', () => {
    expect(lasting('2026-01-01', '2026-01-01')).toBe('1\u00a0dzień');
    expect(lasting('2026-01-01', '2026-06-30')).toBe('6\u00a0miesięcy');
    expect(lasting('2024-01-01', '2025-12-31')).toBe('2\u00a0lata');
  });
});

describe('treasury bonds', () => {
  const bond = { rate: 4.25, period: 3, periods: 12, every: 1 as const };
  it('names the period by its length', () => {
    expect(bondRate(bond)).toBe('4,25% w miesiącu 3 z 12');
    expect(bondRate({ ...bond, periods: 10, every: 12 })).toBe('4,25% w roku 3 z 10');
    expect(bondRate({ ...bond, periods: 1, every: 3 })).toBe('4,25% w skali roku');
    expect(bondGap(bond)).toBe('miesiąc 3 liczony bez odsetek');
    expect(bondGap({ ...bond, every: 12 })).toBe('rok 3 liczony bez odsetek');
    expect(bondGap({ ...bond, every: 3 })).toBe('liczone bez odsetek');
  });

  it('says what an early redemption gives, or nothing', () => {
    expect(bondEarly({ early: { price: 104.8, fee: 2 } })).toMatch(/104,80\szł .* opłata 2,00\szł/);
    expect(bondEarly({ early: { price: 100, fee: 0 } })).toMatch(/100,00\szł za obligację, bez odsetek/);
    expect(bondEarly({ early: null })).toBe('');
  });
});
