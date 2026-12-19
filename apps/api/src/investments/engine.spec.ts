import { describe, expect, it } from 'vitest';
import {
  type EngineInstrument,
  type EngineOp,
  fxSplit,
  lastSession,
  ownMoney,
  periods,
  priceLevel,
  quoteOf,
  rateOf,
  valuate,
  xirr,
} from './engine.js';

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

  it('says what sold shares cost and when they were bought, also when bought again later', () => {
    const r = valuate(
      [
        op('buy', '2024-01-01', 10, 100, -1000),
        op('buy', '2024-01-02', 10, 110, -1100),
        op('sell', '2024-01-03', 15, 120, 1800),
        op('buy', '2024-01-04', 5, 130, -650),
      ],
      instrument([['2024-01-01', 100]]),
      pln,
      '2024-01-04',
    );
    expect(r.trades.map((t) => t.sold && { cost: t.sold.cost, from: t.sold.from, to: t.sold.to })).toEqual([
      null,
      null,
      { cost: 1550, from: '2024-01-01', to: '2024-01-02' },
      null,
    ]);
    expect(r.trades[2].result).toBe(250);
    expect(r.holdings[0]).toMatchObject({ quantity: 10, realized: 250 });
  });

  it('moves evenly between trades while there are no quotes', () => {
    const r = valuate(
      [op('buy', '2024-01-01', 10, 100, -1000), op('sell', '2024-01-05', 10, 140, 1400)],
      instrument([]),
      pln,
      '2024-01-08',
    );
    expect(pnl(r).map((p) => p.pnl)).toEqual([0, 100, 200, 300, 400, 400]);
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

describe('after inflation', () => {
  const history = () => [
    op('buy', '2024-01-02', 10, 100, -1000),
    op('buy', '2024-02-01', 10, 110, -1100),
    op('sell', '2024-03-01', 5, 120, 600),
    op('dividend', '2024-03-05', null, null, 20),
  ];
  const prices = instrument([
    ['2024-01-02', 100],
    ['2024-02-01', 110],
    ['2024-03-01', 120],
    ['2024-04-01', 115],
  ]);

  it('gives the same result as without it when prices do not change', () => {
    const flat = priceLevel([
      { month: '2024-01', value: 104.2 },
      { month: '2024-02', value: 104.2 },
    ]);
    const nominal = valuate(history(), prices, pln, '2024-04-03');
    const real = valuate(history(), prices, pln, '2024-04-03', flat);
    expect(real.points.length).toBe(nominal.points.length);
    real.points.forEach((p, i) => {
      for (const k of ['value', 'cost', 'realized', 'income', 'bought'] as const) {
        expect(p[k]).toBeCloseTo(nominal.points[i][k], 9);
      }
    });
    // Ids differ between the two histories.
    const held = (x: typeof real) =>
      x.holdings.map((h) => ({ ...h, lots: h.lots.map((l) => [l.date, l.quantity, l.cost]) }));
    expect(held(real)).toEqual(held(nominal));
    const results = (x: typeof real) => x.trades.map((t) => t.result);
    expect(results(real)).toEqual(results(nominal));
  });

  it('moves every purchase, sale and dividend to the prices of the day', () => {
    const level = priceLevel([
      { month: '2024-01', value: 100 },
      { month: '2024-02', value: 110 },
      { month: '2024-03', value: 121 },
    ]);
    const r = valuate(history(), prices, pln, '2024-04-01', level);
    const end = r.points.at(-1)!;
    // April is not known yet, so March counts.
    expect(end.cost).toBeCloseTo(500 * 1.21 + 1100 * 1.1, 6);
    expect(end.realized).toBeCloseTo(600 - 500 * 1.21, 6);
    expect(end.income).toBeCloseTo(20, 6);
    expect(end.bought).toBeCloseTo(1000 * 1.21 + 1100 * 1.1, 6);
    expect(end.value).toBe(15 * 115);
    expect(r.holdings[0]).toMatchObject({ cost: 1600, realized: 100 });
    const jan = r.points.find((p) => p.date === '2024-01-31')!;
    expect(jan.cost).toBeCloseTo(1000, 6);
  });
});

describe('priceLevel', () => {
  const level = priceLevel([
    { month: '2024-03', value: 3 },
    { month: '2024-01', value: 1 },
  ]);
  it('takes the month of the day, the last known one after the end and the first before the start', () => {
    expect(['2023-12-31', '2024-01-15', '2024-02-10', '2024-03-31', '2025-06-01'].map(level)).toEqual([
      1, 1, 1, 3, 3,
    ]);
  });
  it('is flat without data', () => {
    expect(priceLevel([])('2024-01-01')).toBe(1);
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

describe('quote currency', () => {
  const usd = (prices: [string, number][]) => instrument(prices, [], 'USD');
  const rates =
    (table: Record<string, number>): ((c: string, d: string) => number) =>
    (c, d) =>
      c === 'PLN' ? 1 : (Object.entries(table).findLast(([day]) => day <= d)?.[1] ?? 1);

  it('a flat price and a rising dollar: nothing in dollars, all of the zloty result from the rate', () => {
    const ops = [op('buy', '2024-01-02', 10, 100, -4000)];
    const prices = usd([
      ['2024-01-02', 100],
      ['2024-03-01', 100],
    ]);
    const fx = rates({ '2024-01-02': 4, '2024-03-01': 4.4 });
    const inPln = valuate(ops, prices, fx, '2024-03-01').holdings[0];
    const inUsd = valuate(ops, prices, fx, '2024-03-01', undefined, 'quote').holdings[0];
    expect(inUsd.value - inUsd.cost).toBeCloseTo(0, 6);
    expect(inPln.value - inPln.cost).toBeCloseTo(400, 6);
    const split = fxSplit(inPln, inUsd)!;
    expect(split.price).toBeCloseTo(0, 6);
    expect(split.fx).toBeCloseTo(400, 6);
  });

  it('the parts from the price and from the rate add up to the result in zloty', () => {
    const ops = [op('buy', '2024-01-02', 10, 100, -4000)];
    const prices = usd([
      ['2024-01-02', 100],
      ['2024-03-01', 120],
    ]);
    const fx = rates({ '2024-01-02': 4, '2024-03-01': 3.8 });
    const inPln = valuate(ops, prices, fx, '2024-03-01').holdings[0];
    const inUsd = valuate(ops, prices, fx, '2024-03-01', undefined, 'quote').holdings[0];
    const split = fxSplit(inPln, inUsd)!;
    expect(inUsd.value - inUsd.cost).toBeCloseTo(200, 6);
    expect(split.price).toBeCloseTo(760, 6);
    expect(split.price + split.fx).toBeCloseTo(inPln.value - inPln.cost, 6);
  });

  it('the rate comes from what was typed, else from the amount paid, else from NBP', () => {
    const trade = { quantity: 10, price: 100 };
    const nbp = () => 4.1;
    expect(rateOf({ ...trade, amount: -3950, fxRate: 3.9, fxSource: 'entered' }, nbp)).toEqual({
      rate: 3.9,
      source: 'entered',
    });
    expect(rateOf({ ...trade, amount: -3950 }, nbp)).toEqual({ rate: 3.95, source: 'account' });
    expect(rateOf({ ...trade, amount: null }, nbp)).toEqual({ rate: 4.1, source: 'nbp' });

    const prices = usd([['2024-01-02', 100]]);
    const fx = rates({ '2024-01-02': 4.1 });
    const costOf = (o: EngineOp) => valuate([o], prices, fx, '2024-01-02').holdings[0].cost;
    expect(
      costOf({ ...op('buy', '2024-01-02', 10, 100, -3950), fxRate: 3.9, fxSource: 'entered' }),
    ).toBeCloseTo(3900, 6);
    expect(costOf({ ...op('buy', '2024-01-02', 10, 100, -3950), fxSource: 'account' })).toBeCloseTo(3950, 6);
    expect(costOf({ ...op('buy', '2024-01-02', 10, 100, -4100), fxRate: 4.1, fxSource: 'nbp' })).toBeCloseTo(
      4100,
      6,
    );
  });

  it('dividends and fees in dollars use the rate of their own day; a split keeps the cost', () => {
    const ops = [
      op('buy', '2024-01-02', 10, 100, -4000),
      op('dividend', '2024-02-01', null, null, 50),
      { ...op('fee', '2024-02-02', null, null, -8), fxRate: 4, fxSource: 'entered' as const },
    ];
    const prices = instrument([['2024-03-01', 60]], [{ date: '2024-02-15', ratio: 2 }], 'USD');
    const fx = rates({ '2024-01-02': 4, '2024-02-01': 5 });
    const h = valuate(ops, prices, fx, '2024-03-01', undefined, 'quote').holdings[0];
    expect(h.quantity).toBe(20);
    expect(h.cost).toBeCloseTo(1000, 6);
    expect(h.income).toBeCloseTo(10 - 2, 6);
    expect(h.value).toBeCloseTo(1200, 6);
  });

  it('prices in pence count in pounds; without a price the traded one stays', () => {
    const pence = instrument([['2024-01-02', 250]], [], 'GBp');
    const fx = rates({ '2024-01-02': 5 });
    const ops = [{ ...op('buy', '2024-01-02', 10, 250, -125), priceCurrency: 'GBp' }];
    const h = valuate(
      ops,
      pence,
      (c, d) => (c === 'GBp' ? fx('GBP', d) / 100 : fx(c, d)),
      '2024-01-02',
      undefined,
      'quote',
    ).holdings[0];
    expect(h.cost).toBeCloseTo(25, 6);
    expect(h.value).toBeCloseTo(25, 6);

    const none = instrument([], [], 'USD');
    const t = valuate([op('buy', '2024-01-02', 10, 100, -4000)], none, fx, '2024-01-02', undefined, 'quote')
      .holdings[0];
    expect(t).toMatchObject({ priceSource: 'traded' });
    expect(t.price).toBeCloseTo(100, 6);
  });

  it('operations from before the change give the same zloty numbers', () => {
    const plain = [op('buy', '2024-01-02', 10, 100, -4012.34), op('sell', '2024-02-01', 4, 110, 1700.5)];
    const filled = plain.map((o) => ({
      ...o,
      priceCurrency: 'USD',
      fxRate: Math.abs(o.amount) / (o.quantity! * o.price!),
      fxSource: 'account' as const,
    }));
    const prices = usd([
      ['2024-01-02', 100],
      ['2024-03-01', 105],
    ]);
    const fx = rates({ '2024-01-02': 4, '2024-03-01': 4.2 });
    expect(valuate(filled, prices, fx, '2024-03-01')).toEqual(valuate(plain, prices, fx, '2024-03-01'));
  });
});

describe('stated values', () => {
  const ppk = (date: string, amount: number): EngineOp => ({
    ...op('value', date, null, null, amount),
    accountId: 2,
    instrumentId: null,
  });

  it('shows the change of a value-only account and takes no profit from it', () => {
    const r = valuate([ppk('2024-01-02', 1000), ppk('2024-01-04', 1250)], new Map(), pln, '2024-01-05');
    expect(r.points.map((p) => [p.date, p.value])).toEqual([
      ['2024-01-02', 1000],
      ['2024-01-03', 1000],
      ['2024-01-04', 1250],
      ['2024-01-05', 1250],
    ]);
    expect(pnl(r).every((p) => p.pnl === 0)).toBe(true);
    expect(r.snapshots).toEqual([
      { accountId: 2, date: '2024-01-04', value: 1250, first: 1000, firstDate: '2024-01-02' },
    ]);
  });

  it('adds the stated value to shares on other accounts without touching their result', () => {
    const r = valuate(
      [op('buy', '2024-01-02', 10, 100, -1000), ppk('2024-01-03', 500)],
      instrument([
        ['2024-01-02', 100],
        ['2024-01-03', 110],
      ]),
      pln,
      '2024-01-03',
    );
    expect(r.points.at(-1)).toMatchObject({ value: 1600, cost: 1500 });
    expect(pnl(r).at(-1)!.pnl).toBe(100);
  });
});

describe('single purchases', () => {
  const quotes: [string, number][] = [
    ['2024-01-01', 100],
    ['2024-01-02', 110],
    ['2024-01-03', 121],
  ];

  it('keeps what is left of each purchase and what a sale took from it', () => {
    const buys = [op('buy', '2024-01-01', 10, 100, -1000), op('buy', '2024-01-02', 10, 110, -1100)];
    const r = valuate(
      [...buys, op('sell', '2024-01-03', 15, 121, 1815)],
      instrument(quotes),
      pln,
      '2024-01-03',
    );
    expect(r.trades[2].sold!.lots).toEqual([
      { id: buys[0].id, date: '2024-01-01', quantity: 10, cost: 1000 },
      { id: buys[1].id, date: '2024-01-02', quantity: 5, cost: 550 },
    ]);
    expect(r.holdings[0].lots).toEqual([{ id: buys[1].id, date: '2024-01-02', quantity: 5, cost: 550 }]);
  });

  it('counts the last session from the quote before it, shares bought that day from their cost', () => {
    const ins = instrument(quotes);
    const [h] = valuate(
      [op('buy', '2024-01-01', 10, 100, -1000), op('buy', '2024-01-03', 10, 120, -1200)],
      ins,
      pln,
      '2024-01-03',
    ).holdings;
    const s = lastSession(h, ins.get(1)!, pln)!;
    expect(s).toEqual({ date: '2024-01-03', change: 120, before: 2300 });
  });

  it('has no last session with one quote only', () => {
    const ins = instrument([['2024-01-01', 100]]);
    const [h] = valuate([op('buy', '2024-01-01', 1, 100, -100)], ins, pln, '2024-01-01').holdings;
    expect(lastSession(h, ins.get(1)!, pln)).toBeNull();
  });
});

describe('edge cases', () => {
  it('returns nothing without operations or when they all come after the end', () => {
    const empty = { points: [], holdings: [], snapshots: [], trades: [], oversold: [] };
    expect(valuate([], instrument([]), pln, '2024-01-01')).toEqual(empty);
    expect(valuate([op('buy', '2024-02-01', 1, 10, -10)], instrument([]), pln, '2024-01-31')).toEqual(empty);
  });

  it('skips operations without shares and keeps a purchase without a price at its amount', () => {
    const r = valuate(
      [
        op('buy', '2024-01-02', null, 10, -10),
        op('sell', '2024-01-02', 0, 10, 10),
        op('buy', '2024-01-02', 2, null, -30),
      ],
      instrument([]),
      pln,
      '2024-01-02',
    );
    expect(r.trades).toHaveLength(1);
    expect(r.holdings[0]).toMatchObject({
      quantity: 2,
      cost: 30,
      value: 30,
      price: 15,
      priceSource: 'traded',
    });
  });

  it('values an instrument it knows nothing about at the traded price in either view', () => {
    const ops = [{ ...op('buy', '2024-01-02', 4, 25, -100), instrumentId: 7 }];
    for (const view of ['PLN', 'quote'] as const) {
      const h = valuate(ops, new Map(), pln, '2024-01-03', undefined, view).holdings[0];
      expect(h).toMatchObject({ instrumentId: 7, quantity: 4, cost: 100, value: 100, priceSource: 'traded' });
    }
  });

  it('a dividend without shares or prices shows as income at a zero price', () => {
    const r = valuate([op('dividend', '2024-01-02', null, null, 12.34)], instrument([]), pln, '2024-01-05');
    expect(r.holdings).toEqual([
      {
        accountId: 1,
        instrumentId: 1,
        quantity: 0,
        cost: 0,
        lots: [],
        value: 0,
        realized: 0,
        income: 12.34,
        price: 0,
        priceDate: '2024-01-05',
        priceSource: 'traded',
      },
    ]);
  });

  it('a typed rate with no amount on the account still gives the sign of the trade', () => {
    const fx = (c: string) => (c === 'USD' ? 4 : 1);
    const entered = { priceCurrency: 'USD', fxRate: 4.5, fxSource: 'entered' as const };
    const r = valuate(
      [
        { ...op('buy', '2024-01-02', 10, 10, 0), ...entered },
        { ...op('sell', '2024-01-03', 5, 12, 0), ...entered },
      ],
      instrument([['2024-01-02', 10]], [], 'USD'),
      fx,
      '2024-01-03',
    );
    expect(r.trades.map((t) => t.amount)).toEqual([450, 270]);
    expect(r.trades[1].result).toBeCloseTo(270 - 225, 9);
  });

  it('in the quote view a price in another currency goes through zloty', () => {
    const fx = (c: string) => ({ USD: 4, EUR: 4.4 })[c] ?? 1;
    const ops = [{ ...op('buy', '2024-01-02', 10, 10, -440), priceCurrency: 'EUR' }];
    const h = valuate(ops, instrument([['2024-01-02', 11]], [], 'USD'), fx, '2024-01-02', undefined, 'quote')
      .holdings[0];
    expect(h.cost).toBeCloseTo(110, 9);
    expect(h.value).toBeCloseTo(110, 9);
  });

  it('in the quote view a stated value stays in the account currency', () => {
    const value: EngineOp = {
      ...op('value', '2024-01-02', null, null, 100),
      currency: 'EUR',
      instrumentId: null,
    };
    const r = valuate([value], new Map(), () => 4.3, '2024-01-02', undefined, 'quote');
    expect(r.points[0]).toMatchObject({ value: 100, cost: 100 });
    expect(r.snapshots[0]).toMatchObject({ value: 100, first: 100 });
  });

  it('sells all of many small purchases without float leftovers', () => {
    const r = valuate(
      [
        op('buy', '2024-01-02', 0.1, 1, -0.1),
        op('buy', '2024-01-02', 0.2, 1, -0.2),
        op('sell', '2024-01-03', 0.3, 1, 0.3),
      ],
      instrument([['2024-01-02', 1]]),
      pln,
      '2024-01-03',
    );
    expect(r.oversold).toEqual([]);
    expect(r.holdings[0]).toMatchObject({ quantity: 0, cost: 0, value: 0 });
    expect(r.trades[2].sold!.cost).toBeCloseTo(0.3, 12);
    expect(Math.round(r.trades[2].result! * 100)).toBe(0);
  });

  it('adds a hundred dividends of one grosz to one zloty', () => {
    const ops = [
      op('buy', '2024-01-02', 1, 10, -10),
      ...Array.from({ length: 100 }, () => op('dividend', '2024-01-03', null, null, 0.01)),
    ];
    const r = valuate(ops, instrument([['2024-01-02', 10]]), pln, '2024-01-03');
    expect(Math.round(r.holdings[0].income * 100)).toBe(100);
    expect(r.points.at(-1)!.income).toBeCloseTo(1, 12);
  });

  it('counts days across the year end and the clock change, skipping weekends without trades', () => {
    const r = valuate(
      [op('buy', '2026-03-27', 1, 10, -10)],
      instrument([['2026-03-27', 10]]),
      pln,
      '2026-03-31',
    );
    expect(r.points.map((p) => p.date)).toEqual(['2026-03-27', '2026-03-30', '2026-03-31']);
    const autumn = valuate([op('buy', '2026-10-23', 1, 10, -10)], instrument([]), pln, '2026-10-25');
    expect(autumn.points.map((p) => p.date)).toEqual(['2026-10-23', '2026-10-25']);
    const year = valuate([op('buy', '2026-12-31', 1, 10, -10)], instrument([]), pln, '2027-01-01');
    expect(year.points.map((p) => p.date)).toEqual(['2026-12-31', '2027-01-01']);
    const leap = valuate([op('buy', '2028-02-28', 1, 10, -10)], instrument([]), pln, '2028-03-01');
    expect(leap.points.map((p) => p.date)).toEqual(['2028-02-28', '2028-02-29', '2028-03-01']);
  });
});

describe('rateOf, quoteOf and fxSplit', () => {
  it('without quantity or price the account cannot tell the rate', () => {
    expect(rateOf({ quantity: null, price: 10, amount: -100 }, () => 4)).toEqual({ rate: 4, source: 'nbp' });
    expect(rateOf({ quantity: 10, price: null, amount: -100, fxRate: 3.8 }, () => 4)).toEqual({
      rate: 3.8,
      source: 'nbp',
    });
  });

  it('knows the quote currency only when the instrument has one', () => {
    expect(quoteOf(undefined)).toBeNull();
    expect(quoteOf({ currency: null })).toBeNull();
    expect(quoteOf({ currency: 'GBp' })).toBe('GBP');
  });

  it('cannot split a result without a value', () => {
    expect(fxSplit({ value: 0, cost: 100 }, { value: 25, cost: 25 })).toBeNull();
    expect(fxSplit({ value: 100, cost: 100 }, { value: 0, cost: 25 })).toBeNull();
  });
});

describe('periods: merging', () => {
  const series = (...v: number[]) =>
    v.map((pnl, i) => ({ date: `2024-01-${String(i + 1).padStart(2, '0')}`, pnl }));
  const span = (p: ReturnType<typeof periods>) => p.map((x) => [x.from, x.to, x.sign]);

  it('gives nothing for an empty series and one stretch for one sign', () => {
    expect(periods([], [])).toEqual([]);
    expect(span(periods(series(0, 0.004, 2, 1), []))).toEqual([['2024-01-01', '2024-01-04', 1]]);
  });

  it('keeps two short stretches when the older one has no neighbour to join', () => {
    expect(span(periods(series(1, 1, -1), [], 5))).toEqual([
      ['2024-01-01', '2024-01-02', 1],
      ['2024-01-03', '2024-01-03', -1],
    ]);
  });

  it('joins a short stretch in the middle with both neighbours', () => {
    expect(span(periods(series(1, 1, 1, 1, 1, -1, -1, 1, 1, 1, 1, 1, -1), [], 3))).toEqual([
      ['2024-01-01', '2024-01-12', 1],
      ['2024-01-13', '2024-01-13', -1],
    ]);
  });

  it('joins a short first stretch with the next one and counts trades inside', () => {
    const trade = (date: string, type: 'buy' | 'sell', amount: number) =>
      ({
        id: 1,
        date,
        type,
        accountId: 1,
        instrumentId: 1,
        quantity: 1,
        amount,
        result: null,
        sold: null,
      }) as const;
    const p = periods(
      series(-1, 1, 3, 2, 1, 1, -1, -2, -1, -1, -1),
      [
        trade('2024-01-01', 'buy', 100.1),
        trade('2024-01-03', 'buy', 200.2),
        trade('2024-01-04', 'sell', 50),
        trade('2024-01-08', 'sell', 10),
      ],
      3,
    );
    expect(span(p)).toEqual([
      ['2024-01-01', '2024-01-06', 1],
      ['2024-01-07', '2024-01-11', -1],
    ]);
    expect(p[0]).toMatchObject({ peak: 3, peakDate: '2024-01-03', end: 1, buys: 2, sells: 1 });
    expect(p[0].buysAmount).toBeCloseTo(300.3, 9);
    expect(p[1]).toMatchObject({ peak: -2, peakDate: '2024-01-08', buys: 0, sells: 1 });
  });
});

describe('xirr: no answer', () => {
  it('for less than a quarter of a year', () => {
    expect(
      xirr([
        { date: '2024-01-01', amount: -100 },
        { date: '2024-03-01', amount: 110 },
      ]),
    ).toBeNull();
  });

  it('for a rate beyond what it searches', () => {
    expect(
      xirr([
        { date: '2023-01-01', amount: -100 },
        { date: '2024-01-01', amount: 1_000_000 },
      ]),
    ).toBeNull();
  });

  it('finds a loss across a leap year', () => {
    expect(
      xirr([
        { date: '2027-12-31', amount: -100 },
        { date: '2028-12-30', amount: 90 },
      ]),
    ).toBeCloseTo(-0.1, 5);
  });
});

describe('cases found by breaking the engine', () => {
  const usd = (prices: [string, number][]) => instrument(prices, [], 'USD');

  it('the amount paid tells the rate even for a trade under one unit', () => {
    expect(rateOf({ quantity: 1, price: 0.5, amount: -2 }, () => 9)).toEqual({ rate: 4, source: 'account' });
  });

  it('a trade on the day of a split is already in the new units', () => {
    const r = valuate(
      [op('buy', '2024-01-03', 10, null, -1000)],
      instrument([['2024-01-03', 100]], [{ date: '2024-01-03', ratio: 2 }]),
      pln,
      '2024-01-03',
    );
    expect(r.holdings[0].quantity).toBe(10);
  });

  it('a reverse split merges shares bought before it', () => {
    const r = valuate(
      [op('buy', '2024-01-01', 4, 25, -100)],
      instrument([['2024-01-01', 100]], [{ date: '2024-01-03', ratio: 0.25 }]),
      pln,
      '2024-01-04',
    );
    expect(r.holdings[0].quantity).toBe(1);
  });

  it('a buy and a sell of the same second go buy first, purchases of one second by id', () => {
    const buy = op('buy', '2024-01-02', 1, 100, -100);
    const sell = op('sell', '2024-01-02', 1, 120, 120);
    const r = valuate([sell, buy], instrument([['2024-01-02', 120]]), pln, '2024-01-02');
    expect(r.oversold).toEqual([]);
    expect(r.holdings[0].realized).toBe(20);

    const first = op('buy', '2024-01-02', 1, 100, -100);
    const second = op('buy', '2024-01-02', 1, 200, -200);
    const s = valuate(
      [second, first, op('sell', '2024-01-03', 1, 300, 300)],
      instrument([['2024-01-02', 300]]),
      pln,
      '2024-01-03',
    );
    expect(s.trades.at(-1)!.sold!.cost).toBe(100);
  });

  it('a cash deposit before the first trade does not start the series', () => {
    const deposit: EngineOp = { ...op('deposit', '2024-01-01', null, null, 1000), instrumentId: null };
    const r = valuate([deposit, op('buy', '2024-01-03', 1, 100, -100)], instrument([]), pln, '2024-01-03');
    expect(r.points.map((p) => p.date)).toEqual(['2024-01-03']);
  });

  it('a buy on a Saturday gets its own point, a quiet Sunday does not', () => {
    const r = valuate([op('buy', '2024-01-06', 1, 100, -100)], instrument([]), pln, '2024-01-08');
    expect(r.points.map((p) => p.date)).toEqual(['2024-01-06', '2024-01-08']);
  });

  it('a purchase paid in dollars counts in zloty at the rate of its day', () => {
    const buy = { ...op('buy', '2024-01-02', 1, 100, -100), currency: 'USD' };
    const h = valuate([buy], usd([['2024-01-02', 100]]), (c) => (c === 'USD' ? 4 : 1), '2024-01-02')
      .holdings[0];
    expect(h.cost).toBe(400);
  });

  it('a typed rate holds for a trade under one unit', () => {
    const buy = { ...op('buy', '2024-01-02', 1, 0.5, -3), fxRate: 4, fxSource: 'entered' as const };
    const h = valuate([buy], usd([['2024-01-02', 0.5]]), (c) => (c === 'USD' ? 4 : 1), '2024-01-02')
      .holdings[0];
    expect(h.cost).toBe(2);
  });

  it('in the quote view money of a euro account goes through zloty into dollars', () => {
    const fx = (c: string) => ({ USD: 4, EUR: 4.5 })[c] ?? 1;
    const buy = { ...op('buy', '2024-01-02', 10, 10, -100), currency: 'EUR', priceCurrency: 'EUR' };
    const h = valuate([buy], usd([['2024-01-02', 11.25]]), fx, '2024-01-02', undefined, 'quote').holdings[0];
    expect(h.cost).toBeCloseTo(112.5, 9);

    const dividend = { ...op('dividend', '2024-01-02', null, null, 10), currency: 'EUR' };
    const d = valuate([dividend], usd([]), fx, '2024-01-02', undefined, 'quote').holdings[0];
    expect(d.income).toBeCloseTo(11.25, 9);
  });

  it('in the quote view a dividend of a listing in pence counts in pounds', () => {
    const fx = (c: string) => ({ GBp: 0.05 })[c] ?? 1;
    const r = valuate(
      [op('dividend', '2024-01-02', null, null, 50)],
      instrument([], [], 'GBp'),
      fx,
      '2024-01-02',
      undefined,
      'quote',
    );
    expect(r.holdings[0].income).toBeCloseTo(10, 9);
  });

  it('a stated value in euro counts in zloty at the rate of each day', () => {
    const value: EngineOp = {
      ...op('value', '2024-01-02', null, null, 100),
      currency: 'EUR',
      instrumentId: null,
    };
    const r = valuate(
      [value],
      new Map(),
      (c, d) => (c === 'EUR' ? (d < '2024-01-03' ? 4 : 5) : 1),
      '2024-01-03',
    );
    expect(r.points.map((p) => p.value)).toEqual([400, 500]);
  });

  it('periods: five days is long enough by default, four is not; the first of equal peaks counts', () => {
    const series = (...v: number[]) =>
      v.map((pnl, i) => ({ date: `2024-02-${String(i + 1).padStart(2, '0')}`, pnl }));
    const span = (p: ReturnType<typeof periods>) => p.map((x) => [x.from, x.to, x.sign]);
    expect(span(periods(series(-1, -1, -1, -1, -1, 1, 2, 2, 1, 1, 1), []))).toEqual([
      ['2024-02-01', '2024-02-05', -1],
      ['2024-02-06', '2024-02-11', 1],
    ]);
    expect(periods(series(-1, -1, -1, -1, -1, 1, 2, 2, 1, 1, 1), [])[1].peakDate).toBe('2024-02-07');
    expect(span(periods(series(-1, -1, -1, -1, 1, 1, 1, 1, 1, 1), []))).toEqual([
      ['2024-02-01', '2024-02-10', 1],
    ]);
    expect(span(periods(series(-1, 1, 1, 1, 1, 1, 1), [], 5))).toEqual([['2024-02-01', '2024-02-07', 1]]);
  });
});

describe('against textbooks', () => {
  const flows = (...amounts: number[]) => amounts.map((amount, i) => ({ date: `${2021 + i}-01-01`, amount }));

  it('money-weighted return of two CFA preparation examples', () => {
    // analystprep.com: 10 000 in, 5 000 a year later, 25 000 at the end: 35.08%.
    expect(xirr(flows(-10_000, -5_000, 25_000))).toBeCloseTo(0.3508, 4);
    // One share at 85, another at 87 less a dividend of 4, both sold at 90 with 8 of dividends: 7.71%.
    expect(xirr(flows(-85, -83, 188))).toBeCloseTo(0.0771, 4);
  });

  it('gives no yearly rate for less than a year', () => {
    expect(
      xirr([
        { date: '2026-01-01', amount: -100 },
        { date: '2026-12-01', amount: 110 },
      ]),
    ).toBeNull();
  });

  it('price and currency parts add up to (1 + price change)(1 + currency change) - 1', () => {
    // analystprep.com: 101 to 99.6 USD, 1.29 to 1.31 USD for one unit of the home currency: -2.892%.
    const [before, after] = [1 / 1.29, 1 / 1.31];
    const cost = 101 * before;
    const s = fxSplit({ value: 99.6 * after, cost }, { value: 99.6, cost: 101 })!;
    expect((s.price + s.fx) / cost).toBeCloseTo(-0.02892, 4);
  });

  it('counts money that goes from one share into the next only once', () => {
    const r = valuate(
      [
        op('buy', '2024-01-01', 10, 100, -1000),
        op('sell', '2024-01-03', 10, 100, 1000),
        op('buy', '2024-01-04', 10, 100, -1000),
      ],
      instrument([
        ['2024-01-01', 100],
        ['2024-01-05', 110],
      ]),
      pln,
      '2024-01-05',
    );
    expect(ownMoney(r.points)).toBe(1000);
    expect(r.points.at(-1)).toMatchObject({ value: 1100, bought: 2000 });
  });
});
