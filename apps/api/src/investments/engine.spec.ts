import { describe, expect, it } from 'vitest';
import { type EngineInstrument, type EngineOp, periods, valuate, xirr } from './engine.js';

let id = 0;
const op = (
  type: string,
  date: string,
  quantity: number | null,
  price: number | null,
  amount: number,
): EngineOp => ({
  id: ++id,
  accountId: 1,
  instrumentId: 1,
  type,
  date,
  time: `${date}T10:00:00`,
  quantity,
  price,
  amount,
  currency: 'PLN',
});
const instrument = (prices: [string, number][], splits: EngineInstrument['splits'] = [], currency = 'PLN') =>
  new Map([[1, { id: 1, currency, prices: prices.map(([date, close]) => ({ date, close })), splits }]]);
const pln = () => 1;
const pnl = (r: ReturnType<typeof valuate>) =>
  r.points.map((p) => ({
    date: p.date,
    pnl: Math.round((p.value - p.cost + p.realized + p.income) * 100) / 100,
  }));

describe('valuate', () => {
  it('shows each stretch above and below zero, also after buying more', () => {
    const r = valuate(
      [op('buy', '2024-01-01', 10, 100, -1000), op('buy', '2024-01-05', 10, 120, -1200)],
      instrument([
        ['2024-01-01', 100],
        ['2024-01-02', 90],
        ['2024-01-03', 110],
        ['2024-01-04', 120],
        ['2024-01-05', 120],
        ['2024-01-08', 105],
        ['2024-01-09', 115],
      ]),
      pln,
      '2024-01-09',
    );
    expect(pnl(r)).toEqual([
      { date: '2024-01-01', pnl: 0 },
      { date: '2024-01-02', pnl: -100 },
      { date: '2024-01-03', pnl: 100 },
      { date: '2024-01-04', pnl: 200 },
      { date: '2024-01-05', pnl: 200 },
      { date: '2024-01-08', pnl: -100 },
      { date: '2024-01-09', pnl: 100 },
    ]);
    expect(periods(pnl(r), r.trades, 1).map((p) => [p.from, p.sign, p.peak, p.buys])).toEqual([
      ['2024-01-01', -1, -100, 1],
      ['2024-01-03', 1, 200, 1],
      ['2024-01-08', -1, -100, 0],
      ['2024-01-09', 1, 100, 0],
    ]);
  });

  it('keeps the result of a sale and uses the oldest shares first', () => {
    const r = valuate(
      [
        op('buy', '2024-01-01', 10, 10, -100),
        op('buy', '2024-01-02', 10, 20, -200),
        op('sell', '2024-01-03', 15, 30, 450),
      ],
      instrument([
        ['2024-01-01', 10],
        ['2024-01-02', 20],
        ['2024-01-03', 30],
      ]),
      pln,
      '2024-01-03',
    );
    expect(r.trades.at(-1)!.result).toBe(250);
    expect(r.points.at(-1)).toMatchObject({ value: 150, cost: 100, realized: 250, bought: 300 });
  });

  it('does not jump on a split', () => {
    const r = valuate(
      [op('buy', '2024-01-01', 1, 400, -400), op('sell', '2024-01-04', 2, 100, 200)],
      instrument(
        [
          ['2024-01-01', 100],
          ['2024-01-02', 100],
          ['2024-01-03', 100],
          ['2024-01-04', 100],
        ],
        [{ date: '2024-01-03', ratio: 4 }],
      ),
      pln,
      '2024-01-04',
    );
    expect(pnl(r).every((p) => p.pnl === 0)).toBe(true);
    expect(r.holdings[0].quantity).toBe(2);
  });

  it('leaves quantities alone when the file is already adjusted for the split', () => {
    const r = valuate(
      [op('buy', '2024-01-01', 4, 100, -400)],
      instrument([['2024-01-01', 101]], [{ date: '2024-01-03', ratio: 4 }]),
      pln,
      '2024-01-04',
    );
    expect(r.holdings[0].quantity).toBe(4);
  });

  it('converts at the rate of the day', () => {
    const r = valuate(
      [op('buy', '2024-01-01', 1, 100, -400)],
      instrument([['2024-01-01', 100]], [], 'USD'),
      (c, d) => (c === 'PLN' ? 1 : d < '2024-01-02' ? 4 : 5),
      '2024-01-02',
    );
    expect(r.points.map((p) => p.value)).toEqual([400, 500]);
  });

  it('falls back to the last traded price', () => {
    const r = valuate([op('buy', '2024-01-01', 2, 50, -100)], instrument([]), pln, '2024-01-02');
    expect(r.holdings[0]).toMatchObject({ value: 100, priceSource: 'traded' });
  });

  it('flags a sale without a purchase and takes no profit from it', () => {
    const r = valuate(
      [op('sell', '2024-01-01', 2, 50, 100)],
      instrument([['2024-01-01', 50]]),
      pln,
      '2024-01-02',
    );
    expect(r.oversold).toEqual([1]);
    expect(r.points.at(-1)).toMatchObject({ value: 0, realized: 0 });
  });

  it('counts dividends, tax and fees', () => {
    const r = valuate(
      [
        op('buy', '2024-01-01', 1, 100, -100),
        op('dividend', '2024-01-06', null, null, 10),
        op('tax', '2024-01-06', null, null, -1.9),
      ],
      instrument([['2024-01-01', 100]]),
      pln,
      '2024-01-08',
    );
    expect(r.points.at(-1)!.income).toBeCloseTo(8.1);
  });
});

describe('periods', () => {
  const series = (...v: number[]) =>
    v.map((pnl, i) => ({ date: `2024-01-${String(i + 1).padStart(2, '0')}`, pnl }));
  it('ignores short blips but keeps the current stretch', () => {
    const p = periods(series(1, 1, 1, 1, 1, -1, 1, 1, 1, 1, 1, -1), [], 3);
    expect(p.map((x) => [x.from, x.to, x.sign])).toEqual([
      ['2024-01-01', '2024-01-11', 1],
      ['2024-01-12', '2024-01-12', -1],
    ]);
  });
});

describe('xirr', () => {
  it('finds the yearly rate', () => {
    expect(
      xirr([
        { date: '2023-01-01', amount: -100 },
        { date: '2024-01-01', amount: 110 },
      ]),
    ).toBeCloseTo(0.1, 5);
  });
  it('gives up on one-sided flows', () => {
    expect(xirr([{ date: '2023-01-01', amount: -100 }])).toBeNull();
  });
});
