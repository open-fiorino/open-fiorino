import { describe, expect, it } from 'vitest';
import { type EngineOp, valuate } from './engine.js';
import { breakdown, cashOf, classOf, deviation, freeCash, indexOn, market, regionOf, shares } from './mix.js';

describe('shares', () => {
  it('adds up to exactly 100% after rounding', () => {
    for (const values of [
      [1, 1, 1],
      [2, 2, 2, 1],
      [33.33, 33.33, 33.34],
      [1, 1, 1, 1, 1, 1, 1],
      [123.45, 0.01, 999.99, 7],
    ]) {
      const s = shares(values);
      expect(Math.round(s.reduce((a, b) => a + b, 0) * 1000)).toBe(1000);
    }
    expect(shares([1, 1, 1])).toEqual([0.334, 0.333, 0.333]);
  });

  it('gives zeros when there is nothing to share', () => {
    expect(shares([0, 0])).toEqual([0, 0]);
    expect(shares([])).toEqual([]);
  });
});

describe('breakdown', () => {
  it('sums by key, largest first', () => {
    expect(
      breakdown([
        { key: 'PLN', value: 100 },
        { key: 'USD', value: 250 },
        { key: 'PLN', value: 50 },
      ]),
    ).toEqual([
      { key: 'USD', value: 250, share: 0.625 },
      { key: 'PLN', value: 150, share: 0.375 },
    ]);
  });
});

describe('classOf and regionOf', () => {
  it('prefers the note, then the source, then the name', () => {
    expect(classOf('stock', 'bond', 'X')).toBe('bond');
    expect(classOf('fund', null, 'X')).toBe('fund');
    expect(classOf(null, null, 'iShares Core MSCI World UCITS ETF')).toBe('fund');
    expect(classOf(null, null, 'Orlen')).toBe('stock');
  });

  it('takes the region of a share from its market and leaves a fund unknown', () => {
    expect(regionOf('PKN.PL', 'stock', null)).toBe('pl');
    expect(regionOf('AAPL.US', 'stock', null)).toBe('us');
    expect(regionOf('SAP.DE', 'stock', null)).toBe('eu');
    expect(regionOf('CEZ.CZ', 'stock', null)).toBe('em');
    expect(regionOf('ABC.JP', 'stock', null)).toBeNull();
    expect(regionOf('VWCE.DE', 'fund', null)).toBeNull();
    expect(regionOf('VWCE.DE', 'fund', 'world')).toBe('world');
    expect(classOf('bond', null, 'EDO0534')).toBe('bond');
    expect(regionOf('EDO0534@2024-05-15', 'bond', null)).toBe('pl');
    expect(regionOf('PKN', 'stock', null)).toBeNull();
    expect(regionOf('ROR0127', 'bond', null)).toBeNull();
  });
});

describe('cashOf', () => {
  const ops = [
    { type: 'deposit', amount: 1000 },
    { type: 'buy', amount: -700 },
    { type: 'dividend', amount: 10 },
    { type: 'tax', amount: -1.9 },
  ];
  it('sums every operation of a complete history', () => {
    expect(cashOf(ops, false)).toBeCloseTo(308.1, 6);
  });
  it('is unknown without a deposit, after selling more than bought, or below zero', () => {
    expect(cashOf(ops.slice(1), false)).toBeNull();
    expect(cashOf(ops, true)).toBeNull();
    expect(cashOf([...ops, { type: 'buy', amount: -400 }], false)).toBeNull();
  });
  it('treats less than half a grosz below zero as nothing and ignores valuations', () => {
    const cents = [
      { type: 'deposit', amount: 0.1 },
      { type: 'deposit', amount: 0.2 },
      { type: 'value', amount: 500 },
    ];
    expect(cashOf([...cents, { type: 'buy', amount: -0.3 }], false)).toBeCloseTo(0, 9);
    expect(cashOf([...cents, { type: 'buy', amount: -0.304 }], false)).toBe(0);
    expect(cashOf([...cents, { type: 'buy', amount: -0.306 }], false)).toBeNull();
  });
});

describe('deviation', () => {
  it('is in percentage points, null without a plan', () => {
    expect(deviation(0.456, 40)).toBe(5.6);
    expect(deviation(0.3, null)).toBeNull();
  });
});

describe('market', () => {
  const prices = [
    { date: '2024-01-01', close: 100 },
    { date: '2024-01-02', close: 110 },
    { date: '2024-01-03', close: 90 },
    { date: '2024-01-04', close: 120 },
    { date: '2024-01-05', close: 130 },
  ];
  const days = prices.map((p) => p.date);

  it('matches a portfolio made of the market fund alone', () => {
    let id = 0;
    const op = (type: string, date: string, quantity: number, price: number, eur: number): EngineOp => ({
      id: ++id,
      accountId: 1,
      instrumentId: 1,
      type,
      date,
      time: `${date}T10:00:00`,
      quantity,
      price,
      amount: eur * 4,
      currency: 'PLN',
    });
    const ops = [
      op('buy', '2024-01-01', 10, 100, -1000),
      op('buy', '2024-01-03', 5, 90, -450),
      op('sell', '2024-01-04', 8, 120, 960),
    ];
    const r = valuate(
      ops,
      new Map([[1, { id: 1, currency: 'EUR', prices, splits: [] }]]),
      (c) => (c === 'PLN' ? 1 : 4),
      '2024-01-05',
    );
    const portfolio = r.points.map((p) => p.value - p.cost + p.realized + p.income);
    const line = market(r.trades, prices, () => 4, days)!;
    expect(line.map((x) => Math.round(x * 100) / 100)).toEqual(
      portfolio.map((x) => Math.round(x * 100) / 100),
    );
  });

  it('sells only what the fund holds', () => {
    const line = market(
      [
        { date: '2024-01-01', type: 'buy', amount: 1000 },
        { date: '2024-01-02', type: 'sell', amount: 5000 },
      ],
      prices,
      () => 1,
      days,
    )!;
    expect(line[1]).toBeCloseTo(100, 6);
    expect(line[4]).toBeCloseTo(100, 6);
  });

  it('is unknown when the fund has no price on the day of the first purchase', () => {
    expect(market([{ date: '2023-12-01', type: 'buy', amount: 100 }], prices, () => 1, days)).toBeNull();
    expect(market([], prices, () => 1, days)).toBeNull();
  });
});

describe('price of the market fund', () => {
  it('is the last close at the rate of the day, and nothing before the first one', () => {
    const prices = [
      { date: '2024-01-02', close: 10 },
      { date: '2024-01-04', close: 12 },
    ];
    const rate = (day: string) => (day < '2024-01-04' ? 4 : 5);
    const days = ['2024-01-01', '2024-01-02', '2024-01-03', '2024-01-05'];
    expect(indexOn(prices, rate, days)).toEqual([null, 40, 40, 60]);
  });
});

describe('freeCash', () => {
  const op = (accountId: number, type: string, amount: number, instrumentId: number | null = null) => ({
    accountId,
    type,
    amount,
    instrumentId,
  });
  it('is told for each account that has a history, in zloty too', () => {
    const accounts = [
      { id: 1, currency: 'PLN' },
      { id: 2, currency: 'USD' },
      { id: 3, currency: 'PLN' },
      { id: 4, currency: 'PLN' },
    ];
    const ops = [
      op(1, 'deposit', 100),
      op(1, 'buy', -60, 7),
      op(2, 'deposit', 10),
      op(4, 'deposit', 50),
      op(4, 'sell', 5, 9),
    ];
    const cash = freeCash(accounts, ops, new Set([9]), (c) => (c === 'USD' ? 4 : 1));
    expect(cash.map((c) => [c.account.id, c.amount, c.value])).toEqual([
      [1, 40, 40],
      [2, 10, 40],
      [4, null, null],
    ]);
    // Assets and free cash are the whole portfolio.
    const parts = shares([300, 120.5, 33.3, 80]);
    expect(Math.round(parts.reduce((s, x) => s + x, 0) * 1000)).toBe(1000);
  });
});
