import { describe, expect, it } from 'vitest';
import type { EngineInstrument } from '../investments/engine.js';
import { MARKET_CODES } from '../prices/symbols.js';
import {
  dividends,
  countryOf,
  deductLosses,
  type LossEntry,
  pit38,
  type RateBefore,
  roundZl,
  sales,
  type TaxOp,
} from './engine.js';
import { RULES, rulesFor, type YearRules } from './rules.js';

const RULES_TEST: YearRules = {
  year: 2026,
  rate: 0.19,
  lossYears: 5,
  lossShare: 0.5,
  lossOnce: 5_000_000,
  deadline: '2027-04-30',
  form: null,
  fields: null,
  treaty: { US: { rate: 0.15, url: 'https://www.podatki.gov.pl/' } },
  sources: [],
};

let nextId = 1;
const op = (type: string, date: string, amount: number, o: Partial<TaxOp> = {}): TaxOp => ({
  id: nextId++,
  accountId: 1,
  account: 'XTB',
  instrumentId: 1,
  symbol: 'AAA.PL',
  name: 'Alfa',
  type,
  date,
  time: `${date}T10:00:00`,
  quantity: null,
  price: null,
  amount,
  currency: 'PLN',
  ...o,
});

/** NBP tables of the test: date → rate; the rate before a day is the newest earlier table. */
const tables =
  (rates: Record<string, number>): RateBefore =>
  (_c, date) => {
    const d = Object.keys(rates)
      .filter((k) => k < date)
      .sort()
      .at(-1);
    return d ? { rate: rates[d], date: d } : null;
  };
const none: RateBefore = () => null;
const noInstruments = new Map<number, EngineInstrument>();
const run = (ops: TaxOp[], year = 2026, rate: RateBefore = none, losses: LossEntry[] = []) =>
  pit38(ops, noInstruments, rate, year, losses, RULES_TEST);

describe('PIT-38 worked by hand', () => {
  it('PLN: commissions on both sides go into costs, tax rounds to full złoty', () => {
    const r = run([
      op('buy', '2025-01-10', -1000, { quantity: 10, price: 100 }),
      op('fee', '2025-01-10', -5),
      op('sell', '2026-03-02', 1500, { quantity: 10, price: 150 }),
      op('fee', '2026-03-02', -5.5),
    ]);
    expect(r.complete).toBe(true);
    expect(r.revenue).toBe(1500);
    expect(r.cost).toBe(1010.5);
    expect(r.fees).toBe(10.5);
    expect(r.income).toBe(489.5);
    // 489.50 → 490 zł; 490 × 19% = 93.10 → 93 zł
    expect(r.base).toBe(490);
    expect(r.tax).toBe(93.1);
    expect(r.taxDue).toBe(93);
    expect(r.total).toBe(93);
  });

  it('USD: revenue and cost at the NBP rate of the last table before each day', () => {
    const rate = tables({ '2026-04-06': 4.0, '2026-04-07': 4.5, '2026-06-12': 3.8, '2026-06-15': 3.0 });
    const usd = { currency: 'USD', symbol: 'AAPL.US', instrumentId: 2 };
    const r = run(
      [
        op('buy', '2026-04-07', -2100, { ...usd, quantity: 15, price: 140 }),
        // Monday: the table before is Friday's.
        op('sell', '2026-06-15', 2400, { ...usd, quantity: 15, price: 160 }),
      ],
      2026,
      rate,
    );
    expect(r.sales[0].rate).toEqual({ rate: 3.8, date: '2026-06-12' });
    expect(r.sales[0].bought[0].rate).toEqual({ rate: 4.0, date: '2026-04-06' });
    expect(r.revenue).toBe(9120); // 2400 × 3.8
    expect(r.cost).toBe(8400); // 2100 × 4.0
    expect(r.income).toBe(720);
    expect(r.tax).toBe(136.8);
    expect(r.taxDue).toBe(137);
  });

  it('split: shares bought before it count in today’s units', () => {
    const instruments = new Map<number, EngineInstrument>([
      [3, { id: 3, currency: 'USD', prices: [], splits: [{ date: '2024-06-10', ratio: 4 }] }],
    ]);
    const s = { instrumentId: 3, symbol: 'BBB.US' };
    const r = pit38(
      [
        op('buy', '2024-05-02', -1000, { ...s, quantity: 10, price: 100 }),
        op('sell', '2026-02-02', 900, { ...s, quantity: 30, price: 30 }),
      ],
      instruments,
      none,
      2026,
      [],
      RULES_TEST,
    );
    expect(r.complete).toBe(true);
    expect(r.sales[0].quantity).toBe(30);
    expect(r.sales[0].bought[0].quantity).toBe(30);
    expect(r.cost).toBe(750); // 30 of 40 shares from 1000 zł
    expect(r.income).toBe(150);
  });

  it('partial sale: FIFO takes the oldest purchase first and leaves the rest', () => {
    const all = sales(
      [
        op('buy', '2025-01-15', -1000, { quantity: 10 }),
        op('buy', '2025-06-16', -1200, { quantity: 10 }),
        op('sell', '2026-03-10', 2250, { quantity: 15 }),
        op('sell', '2026-09-10', 700, { quantity: 5 }),
      ],
      noInstruments,
      none,
    );
    const [first, second] = all.get(2026)!.sales;
    expect(first.bought.map((b) => [b.date, b.quantity, b.cost])).toEqual([
      ['2025-01-15', 10, 1000],
      ['2025-06-16', 5, 600],
    ]);
    expect(first.result).toBe(650);
    expect(second.cost).toBe(600);
    expect(second.result).toBe(100);
  });

  it('loss of an earlier year: counted from the data and deducted at once up to 5 million', () => {
    const r = run([
      op('buy', '2024-02-01', -1000, { quantity: 10 }),
      op('sell', '2024-09-02', 600, { quantity: 10 }),
      op('buy', '2026-02-02', -1000, { quantity: 10 }),
      op('sell', '2026-05-04', 2000, { quantity: 10 }),
    ]);
    expect(r.losses).toEqual([
      {
        year: 2024,
        amount: 400,
        deducted: 0,
        left: 400,
        limit: 400,
        used: 400,
        source: 'computed',
        gap: null,
      },
    ]);
    expect(r.deduction).toBe(400);
    expect(r.base).toBe(600);
    expect(r.taxDue).toBe(114);
  });

  it('loss typed in by hand: half a year once the one-off deduction is spent, none after five years', () => {
    const r = run(
      [op('buy', '2026-02-02', -1000, { quantity: 10 }), op('sell', '2026-05-04', 5000, { quantity: 10 })],
      2026,
      none,
      [
        { year: 2020, amount: 900, deducted: 0 },
        { year: 2022, amount: 2000, deducted: 1500 },
        { year: 2024, amount: 2100, deducted: 1050 },
      ],
    );
    expect(r.losses.map((l) => [l.year, l.left, l.limit, l.used])).toEqual([
      [2022, 500, 500, 500],
      [2024, 1050, 1050, 1050],
    ]);
    expect(r.deduction).toBe(1550);
    expect(r.base).toBe(2450);
    expect(r.tax).toBe(465.5);
    expect(r.taxDue).toBe(466);
  });

  it('a counted loss partly used by a later year keeps the rest', () => {
    const ops = [
      op('buy', '2023-02-01', -2000, { quantity: 10 }),
      op('sell', '2023-09-01', 1000, { quantity: 10 }),
      op('buy', '2024-02-01', -1000, { quantity: 10 }),
      op('sell', '2024-09-02', 1300, { quantity: 10 }),
    ];
    const losses = deductLosses(2026, sales(ops, noInstruments, none), [], RULES_TEST);
    expect(losses).toEqual([
      {
        year: 2023,
        amount: 1000,
        deducted: 300,
        left: 700,
        limit: 700,
        used: 0,
        source: 'computed',
        gap: null,
      },
    ]);
  });

  it('a dividend from the USA: 19% in Poland minus the 15% taken there', () => {
    const rate = tables({ '2026-05-14': 4.0 });
    const us = { currency: 'USD', symbol: 'KO.US', name: 'Coca-Cola', instrumentId: 4 };
    const r = run(
      [
        op('dividend', '2026-05-15', 100, us),
        op('tax', '2026-05-15', -15, us),
        op('dividend', '2026-06-10', 200, { symbol: 'PKO.PL', instrumentId: 5 }),
      ],
      2026,
      rate,
    );
    expect(r.dividends.rows).toEqual([
      {
        date: '2026-05-15',
        symbol: 'KO.US',
        name: 'Coca-Cola',
        country: 'US',
        gross: 400,
        withheld: 60,
        treatyRate: 0.15,
        credit: 60,
      },
    ]);
    expect(r.dividends.tax).toBe(76);
    expect(r.dividends.credit).toBe(60);
    expect(r.dividends.due).toBe(16);
    expect(r.dividends.polish).toBe(200);
    expect(r.total).toBe(16);
  });

  it('more tax taken abroad than the treaty allows: only the treaty part is deducted', () => {
    const us = { symbol: 'KO.US', instrumentId: 4 };
    const r = run([op('dividend', '2026-05-15', 333.33, us), op('tax', '2026-05-15', -100, us)]);
    expect(r.dividends.rows[0].credit).toBe(50); // 15% of 333.33
    expect(r.dividends.tax).toBe(63.33);
    expect(r.dividends.due).toBe(13); // 13.33
  });

  it('a country without a known treaty rate stops the result', () => {
    const r = run([
      op('dividend', '2026-05-15', 100, { symbol: 'X.ZZ' }),
      op('tax', '2026-05-15', -20, { symbol: 'X.ZZ' }),
    ]);
    expect(r.complete).toBe(false);
    expect(r.missing[0].text).toMatch(/ZZ/);
  });
});

describe('incomplete history', () => {
  it('a sale without its purchase stops the result and says what is missing', () => {
    const r = run([
      op('buy', '2026-01-05', -500, { quantity: 5 }),
      op('sell', '2026-03-02', 1200, { quantity: 8 }),
    ]);
    expect(r.complete).toBe(false);
    expect(r.missing).toEqual([
      expect.objectContaining({
        date: '2026-03-02',
        symbol: 'AAA.PL',
        text: expect.stringMatching(/bez zakupu 3 szt/),
      }),
    ]);
  });

  it('a later sale of a position that once oversold is doubtful too', () => {
    const r = run([
      op('sell', '2025-03-02', 100, { quantity: 1 }),
      op('buy', '2025-05-05', -500, { quantity: 5 }),
      op('sell', '2026-03-02', 600, { quantity: 5 }),
    ]);
    expect(r.complete).toBe(false);
  });

  it('a purchase without an NBP rate stops the result in the year it is sold', () => {
    const usd = { currency: 'USD', symbol: 'AAPL.US', instrumentId: 2 };
    const r = run(
      [
        op('buy', '2025-03-03', -500, { ...usd, quantity: 5 }),
        op('sell', '2026-03-02', 600, { ...usd, quantity: 5 }),
      ],
      2026,
      tables({ '2026-02-27': 4.0 }),
    );
    expect(r.complete).toBe(false);
    expect(r.missing).toEqual([
      expect.objectContaining({ date: '2026-03-02', text: expect.stringMatching(/zakupu z 2025-03-03/) }),
    ]);
  });

  it('a purchase commission without an NBP rate stops the result in the year it is sold', () => {
    const usd = { currency: 'USD', symbol: 'AAPL.US', instrumentId: 2 };
    const r = run(
      [
        op('buy', '2025-03-03', -500, { ...usd, quantity: 5, currency: 'PLN' }),
        op('fee', '2025-03-03', -2, usd),
        op('sell', '2026-03-02', 600, { ...usd, quantity: 5, currency: 'PLN' }),
      ],
      2026,
      tables({ '2026-02-27': 4.0 }),
    );
    expect(r.complete).toBe(false);
  });

  it('a year that cannot be counted leaves the use of an older counted loss unknown', () => {
    const ops = [
      op('buy', '2024-02-01', -1000, { quantity: 10 }),
      op('sell', '2024-09-02', 600, { quantity: 10 }),
      op('sell', '2025-03-03', 700, { quantity: 1, symbol: 'BBB.PL', instrumentId: 9 }),
      op('buy', '2026-02-02', -1000, { quantity: 10 }),
      op('sell', '2026-05-04', 2000, { quantity: 10 }),
    ];
    const r = run(ops);
    expect(r.complete).toBe(false);
    expect(r.deduction).toBe(0);
    expect(r.missing.at(-1)!.text).toMatch(/roku 2025.*straty z 2024/);
    const typed = run(ops, 2026, none, [{ year: 2024, amount: 400, deducted: 0 }]);
    expect(typed.complete).toBe(true);
    expect(typed.deduction).toBe(400);
  });

  it('a foreign sale without an NBP rate stops the result', () => {
    const r = run([
      op('buy', '2026-01-05', -500, { quantity: 5, currency: 'USD' }),
      op('sell', '2026-03-02', 600, { quantity: 5, currency: 'USD' }),
    ]);
    expect(r.complete).toBe(false);
    expect(r.missing[0].text).toMatch(/kursu NBP USD/);
  });
});

describe('the table and the form agree', () => {
  it('sums of the rows equal revenue and costs to the grosz', () => {
    const ops: TaxOp[] = [];
    for (let i = 0; i < 40; i++) {
      ops.push(
        op('buy', '2025-03-03', -(100 + i / 7), {
          quantity: 3 + (i % 4),
          instrumentId: 100 + i,
          currency: 'USD',
        }),
      );
      ops.push(op('fee', '2025-03-03', -1.03, { instrumentId: 100 + i, currency: 'USD' }));
      ops.push(
        op('sell', '2026-07-07', 99 + i / 3, {
          quantity: 2 + (i % 3) / 3,
          instrumentId: 100 + i,
          currency: 'USD',
        }),
      );
    }
    const r = run(ops, 2026, tables({ '2025-03-02': 3.9871, '2026-07-06': 3.6543 }));
    const cents = (xs: number[]) => xs.reduce((s, x) => s + Math.round(x * 100), 0);
    expect(r.complete).toBe(true);
    expect(Math.round(r.revenue * 100)).toBe(cents(r.sales.map((s) => s.revenue)));
    expect(Math.round(r.cost * 100)).toBe(cents(r.sales.map((s) => s.cost)));
    expect(Math.round((r.revenue - r.cost) * 100)).toBe(cents(r.sales.map((s) => s.result)));
  });
});

describe('helpers', () => {
  it('rounds to full złoty from 50 groszy up', () => {
    expect([roundZl(10.49), roundZl(10.5), roundZl(0.5), roundZl(136.8)]).toEqual([10, 11, 1, 137]);
  });

  it('reads the country from the XTB suffix', () => {
    expect([countryOf('AAPL.US'), countryOf('SAP.DE_9'), countryOf('CDR.PL'), countryOf('X')]).toEqual([
      'US',
      'DE',
      'PL',
      null,
    ]);
  });
});

describe('rules', () => {
  const OFFICIAL =
    /^https:\/\/((isap|api)\.sejm\.gov\.pl|(www\.)?podatki\.gov\.pl|(www\.)?gov\.pl|(www\.)?zus\.pl)\//;

  it('every rule of every year links to an official source', () => {
    expect(RULES.length).toBeGreaterThan(0);
    for (const r of RULES) {
      expect(r.sources.length, String(r.year)).toBeGreaterThan(0);
      for (const s of r.sources) expect(s.url, s.rule).toMatch(OFFICIAL);
      for (const [c, t] of Object.entries(r.treaty)) expect(t.url, c).toMatch(OFFICIAL);
    }
  });

  it('knows the treaty rate of every foreign market, as article 10 of each treaty says', () => {
    for (const r of RULES) {
      const rates = Object.fromEntries(Object.entries(r.treaty).map(([c, t]) => [c, t.rate]));
      expect(Object.keys(rates).sort()).toEqual(MARKET_CODES.filter((c) => c !== 'PL').sort());
      expect(Object.keys(rates).filter((c) => rates[c] !== 0.15)).toEqual(['BE', 'CZ', 'IT', 'UK']);
      expect(rates).toMatchObject({ BE: 0.1, CZ: 0.05, IT: 0.1, UK: 0.1 });
    }
  });

  it('counts a Czech dividend by its own low rate: tax above it is for the Czech office to give back', () => {
    const r = dividends(
      [
        op('dividend', '2026-07-01', 100, { symbol: 'CEZ.CZ', instrumentId: 9 }),
        op('tax', '2026-07-01', -15, { symbol: 'CEZ.CZ', instrumentId: 9 }),
      ],
      2026,
      () => null,
      rulesFor(2026)!,
    );
    expect(r.result.rows[0]).toMatchObject({ country: 'CZ', treatyRate: 0.05, withheld: 15, credit: 5 });
    expect(r.missing).toEqual([]);
  });

  it('finds a year', () => {
    expect(rulesFor(RULES[0].year)).toBe(RULES[0]);
    expect(rulesFor(1999)).toBeUndefined();
  });
});

describe('limits and boundaries of the 2026 rules', () => {
  const rules = rulesFor(2026)!;
  const run26 = (ops: TaxOp[], year = 2026, losses: LossEntry[] = []) =>
    pit38(ops, noInstruments, none, year, losses, rules);
  const lossThenGain = (sold: number) => [
    op('buy', '2025-02-03', -10_000_000, { quantity: 10 }),
    op('sell', '2025-09-01', sold, { quantity: 10 }),
    op('buy', '2026-02-02', -1_000_000, { quantity: 10 }),
    op('sell', '2026-05-04', 7_000_000, { quantity: 10 }),
  ];

  it('a loss of exactly the one-off limit is deducted whole in one year', () => {
    const r = run26(lossThenGain(5_000_000));
    expect(r.losses).toEqual([
      expect.objectContaining({
        year: 2025,
        amount: 5_000_000,
        left: 5_000_000,
        limit: 5_000_000,
        used: 5_000_000,
      }),
    ]);
    expect(r.deduction).toBe(5_000_000);
    expect(r.base).toBe(1_000_000);
    expect(r.tax).toBe(190_000);
    expect(r.taxDue).toBe(190_000);
  });

  it('one grosz above the one-off limit stays for the next year', () => {
    const ops = lossThenGain(4_999_999.99);
    const r = run26(ops);
    expect(r.losses[0]).toMatchObject({ amount: 5_000_000.01, limit: 5_000_000, used: 5_000_000 });
    expect(r.base).toBe(1_000_000);
    const next = run26(
      [
        ...ops,
        op('buy', '2027-02-01', -100, { quantity: 1 }),
        op('sell', '2027-03-01', 200, { quantity: 1 }),
      ],
      2027,
    );
    expect(next.losses).toEqual([
      {
        year: 2025,
        amount: 5_000_000.01,
        deducted: 5_000_000,
        left: 0.01,
        limit: 0.01,
        used: 0.01,
        source: 'computed',
        gap: null,
      },
    ]);
    expect(next.income).toBe(100);
    expect(next.base).toBe(100);
  });

  it('after the one-off use only half of the loss a year is left to take', () => {
    const r = run26([
      op('buy', '2024-02-01', -10_000_000, { quantity: 10 }),
      op('sell', '2024-09-02', 2_000_000, { quantity: 10 }),
      op('buy', '2025-02-03', -1_000_000, { quantity: 10 }),
      op('sell', '2025-09-01', 5_500_000, { quantity: 10 }),
      op('buy', '2026-02-02', -1_000_000, { quantity: 10 }),
      op('sell', '2026-05-04', 11_000_000, { quantity: 10 }),
    ]);
    expect(r.losses).toEqual([
      {
        year: 2024,
        amount: 8_000_000,
        deducted: 4_500_000,
        left: 3_500_000,
        limit: 3_500_000,
        used: 3_500_000,
        source: 'computed',
        gap: null,
      },
    ]);
    expect(r.base).toBe(6_500_000);
    expect(r.taxDue).toBe(1_235_000);
  });

  it('a loss five years back still counts, six years back does not', () => {
    const r = run26([
      op('buy', '2020-02-03', -1000, { quantity: 10 }),
      op('sell', '2020-09-01', 900, { quantity: 10 }),
      op('buy', '2021-02-01', -1000, { quantity: 10 }),
      op('sell', '2021-09-01', 700, { quantity: 10 }),
      op('buy', '2026-02-02', -1000, { quantity: 10 }),
      op('sell', '2026-05-04', 2000, { quantity: 10 }),
    ]);
    expect(r.losses.map((l) => [l.year, l.used])).toEqual([[2021, 300]]);
    expect(r.base).toBe(700);
  });

  it('a year of income skips typed losses and stops when nothing is left to deduct from', () => {
    const r = run26(
      [
        op('buy', '2022-02-01', -1000, { quantity: 10 }),
        op('sell', '2022-09-01', 500, { quantity: 10 }),
        op('buy', '2023-02-01', -1000, { quantity: 10 }),
        op('sell', '2023-09-01', 700, { quantity: 10 }),
        op('buy', '2024-02-01', -1000, { quantity: 10 }),
        op('sell', '2024-09-02', 1400, { quantity: 10 }),
        op('buy', '2026-02-02', -1000, { quantity: 10 }),
        op('sell', '2026-05-04', 3000, { quantity: 10 }),
      ],
      2026,
      [{ year: 2021, amount: 1000, deducted: 200 }],
    );
    expect(r.losses.map((l) => [l.year, l.source, l.deducted, l.left, l.used])).toEqual([
      [2021, 'manual', 200, 800, 800],
      [2022, 'computed', 400, 100, 100],
      [2023, 'computed', 0, 300, 300],
    ]);
    expect(r.deduction).toBe(1200);
    expect(r.base).toBe(800);
    expect(r.tax).toBe(152);
  });

  it.each([
    [1002.49, 1002, 190.38, 190],
    [1002.5, 1003, 190.57, 191],
  ])('income %s rounds to base %s', (sold, base, tax, due) => {
    const r = run26([
      op('buy', '2026-02-02', -1000, { quantity: 1 }),
      op('sell', '2026-05-04', 1000 + sold, { quantity: 1 }),
    ]);
    expect(r.income).toBe(sold);
    expect(r.base).toBe(base);
    expect(r.tax).toBe(tax);
    expect(r.taxDue).toBe(due);
  });

  it('adds many sales of ten groszy to the grosz', () => {
    const ops = [op('buy', '2026-01-05', -3, { quantity: 30 })];
    for (let i = 0; i < 30; i++) ops.push(op('sell', '2026-02-02', 0.3, { quantity: 1 }));
    const r = run26(ops);
    expect(r.sales.every((s) => s.cost === 0.1 && s.result === 0.2)).toBe(true);
    expect(r.revenue).toBe(9);
    expect(r.cost).toBe(3);
    expect(r.income).toBe(6);
    expect(r.tax).toBe(1.14);
    expect(r.taxDue).toBe(1);
  });

  it('nothing to count gives zeros', () => {
    const r = run26([]);
    expect(r).toMatchObject({
      complete: true,
      revenue: 0,
      cost: 0,
      income: 0,
      loss: 0,
      base: 0,
      tax: 0,
      total: 0,
    });
    expect(r.losses).toEqual([]);
    expect(r.dividends).toMatchObject({ rows: [], gross: 0, due: 0, polish: 0 });
  });
});

describe('year turn', () => {
  it('a sale on 31 December belongs to that year, one on the first working day to the next', () => {
    const usd = { currency: 'USD', symbol: 'AAPL.US', instrumentId: 2 };
    const all = sales(
      [
        op('buy', '2026-06-01', -200, { ...usd, quantity: 2 }),
        op('sell', '2026-12-31', 150, { ...usd, quantity: 1 }),
        op('sell', '2027-01-04', 160, { ...usd, quantity: 1 }),
      ],
      noInstruments,
      tables({ '2026-05-29': 4.0, '2026-12-30': 3.6, '2026-12-31': 3.5 }),
    );
    expect(all.get(2026)!.sales.map((s) => [s.date, s.rate, s.revenue, s.cost])).toEqual([
      ['2026-12-31', { rate: 3.6, date: '2026-12-30' }, 540, 400],
    ]);
    expect(all.get(2027)!.sales.map((s) => [s.date, s.rate, s.revenue, s.cost])).toEqual([
      ['2027-01-04', { rate: 3.5, date: '2026-12-31' }, 560, 400],
    ]);
  });

  it('a dividend counts in the year of its date only', () => {
    const pl = { symbol: 'KO.US', instrumentId: 4 };
    const r = run([op('dividend', '2025-12-31', 100, pl), op('dividend', '2026-01-02', 200, pl)]);
    expect(r.dividends.rows.map((x) => x.date)).toEqual(['2026-01-02']);
    expect(r.dividends.gross).toBe(200);
  });
});

describe('commissions', () => {
  it('a commission booked at another hour of the trade day still belongs to the trade', () => {
    const r = run([
      op('buy', '2026-01-05', -1000, { quantity: 10, time: '2026-01-05T10:00:00' }),
      op('fee', '2026-01-05', -4, { time: '2026-01-05T10:00:03' }),
      op('sell', '2026-03-02', 1100, { quantity: 10 }),
    ]);
    expect(r.cost).toBe(1004);
    expect(r.fees).toBe(4);
  });

  it('a commission without a trade on that day is left out', () => {
    const r = run([
      op('buy', '2026-01-05', -1000, { quantity: 10 }),
      op('fee', '2026-01-06', -4),
      op('fee', '2026-01-05', -4, { accountId: 2 }),
      op('sell', '2026-03-02', 1100, { quantity: 10 }),
    ]);
    expect(r.cost).toBe(1000);
    expect(r.income).toBe(100);
  });

  it('a trade without a quantity is skipped', () => {
    const r = run([
      op('buy', '2026-01-05', -1000, { quantity: 10 }),
      op('buy', '2026-01-06', -999, { quantity: null }),
      op('sell', '2026-03-02', 1100, { quantity: 10 }),
    ]);
    expect(r.complete).toBe(true);
    expect(r.cost).toBe(1000);
  });
});

describe('dividends', () => {
  it('a foreign dividend without an NBP rate stops the result', () => {
    const r = run([op('dividend', '2026-05-15', 10, { currency: 'USD', symbol: 'KO.US' })]);
    expect(r.complete).toBe(false);
    expect(r.missing).toEqual([
      expect.objectContaining({
        date: '2026-05-15',
        symbol: 'KO.US',
        text: expect.stringMatching(/do dywidendy/),
      }),
    ]);
    expect(r.dividends.rows).toEqual([]);
  });

  it('a listing without a market suffix names itself as the unknown country', () => {
    const r = run([
      op('dividend', '2026-05-15', 100, { symbol: 'XYZ' }),
      op('tax', '2026-05-15', -10, { symbol: 'XYZ' }),
    ]);
    expect(r.dividends.rows[0]).toMatchObject({ country: null, treatyRate: null, credit: 0, withheld: 10 });
    expect(r.dividends.missingTreaty).toEqual(['XYZ']);
    expect(r.dividends.due).toBe(19);
  });

  it('rows of one day go by symbol', () => {
    const r = run([
      op('dividend', '2026-05-15', 10, { symbol: 'MSFT.US', instrumentId: 6 }),
      op('dividend', '2026-05-15', 10, { symbol: 'KO.US', instrumentId: 4 }),
    ]);
    expect(r.dividends.rows.map((x) => x.symbol)).toEqual(['KO.US', 'MSFT.US']);
  });

  it.each([
    [15, 15, 4],
    [15.01, 15, 4],
    [14.99, 14.99, 4],
  ])('withheld %s of 100 zł: credit %s, due %s', (withheld, credit, due) => {
    const us = { symbol: 'KO.US', instrumentId: 4 };
    const r = pit38(
      [op('dividend', '2026-05-15', 100, us), op('tax', '2026-05-15', -withheld, us)],
      noInstruments,
      none,
      2026,
      [],
      rulesFor(2026)!,
    );
    expect(r.dividends.tax).toBe(19);
    expect(r.dividends.credit).toBe(credit);
    expect(r.dividends.due).toBe(due);
  });

  it('credits of many small dividends never exceed the tax on their sum', () => {
    const ops: TaxOp[] = [];
    for (let i = 0; i < 10; i++) {
      ops.push(op('dividend', '2026-05-15', 0.04, { symbol: `S${i}.US`, instrumentId: 200 + i }));
      ops.push(op('tax', '2026-05-15', -0.01, { symbol: `S${i}.US`, instrumentId: 200 + i }));
    }
    const r = run(ops);
    expect(r.dividends.rows.map((x) => x.credit)).toEqual(Array(10).fill(0.01));
    expect(r.dividends.gross).toBe(0.4);
    expect(r.dividends.tax).toBe(0.08);
    expect(r.dividends.credit).toBe(0.08);
    expect(r.dividends.due).toBe(0);
  });
});

describe('cases found by breaking the engine', () => {
  it('a buy and a sell of the same second go buy first, purchases of one second by id', () => {
    const sell = op('sell', '2026-03-02', 1100, { quantity: 10 });
    const buy = op('buy', '2026-03-02', -1000, { quantity: 10 });
    expect(run([sell, buy])).toMatchObject({ complete: true, income: 100 });

    const first = op('buy', '2026-01-05', -100, { quantity: 1 });
    const second = op('buy', '2026-01-05', -200, { quantity: 1 });
    const r = run([second, first, op('sell', '2026-03-02', 300, { quantity: 1 })]);
    expect(r.cost).toBe(100);
  });

  it('a foreign sale without a rate is worth nothing until the rate is known', () => {
    const usd = { currency: 'USD', symbol: 'AAPL.US', instrumentId: 2 };
    const r = run([
      op('buy', '2026-01-05', -100, { ...usd, quantity: 1 }),
      op('sell', '2026-03-02', 150, { ...usd, quantity: 1 }),
    ]);
    expect(r.sales[0]).toMatchObject({ revenue: 0, cost: 0 });
  });

  it('a commission goes to the trade of its own second when two trades share a day', () => {
    const r = run([
      op('buy', '2026-01-05', -1000, { quantity: 10, time: '2026-01-05T10:00:00' }),
      op('buy', '2026-01-05', -1000, { quantity: 10, time: '2026-01-05T12:00:00' }),
      op('fee', '2026-01-05', -4, { time: '2026-01-05T12:00:00' }),
      op('sell', '2026-03-02', 1100, { quantity: 10 }),
    ]);
    expect(r.cost).toBe(1000);
  });

  it('a purchase without a quantity or with zero supplies no shares', () => {
    expect(
      run([op('buy', '2026-01-05', -999, { quantity: null }), op('sell', '2026-03-02', 100, { quantity: 1 })])
        .complete,
    ).toBe(false);
    const r = run([
      op('buy', '2026-01-05', -5, { quantity: 0 }),
      op('buy', '2026-01-06', -1000, { quantity: 10 }),
      op('sell', '2026-03-02', 1100, { quantity: 10 }),
    ]);
    expect(r).toMatchObject({ complete: true, cost: 1000, income: 100 });
  });

  it('a purchase sold in parts splits its amount and commission to the grosz', () => {
    const r = run([
      op('buy', '2026-01-05', -100, { quantity: 3 }),
      op('fee', '2026-01-05', -10),
      op('sell', '2026-02-02', 50, { quantity: 1 }),
      op('sell', '2026-03-02', 100, { quantity: 2 }),
    ]);
    expect(r.sales.map((s) => [s.cost, s.fees, s.bought.map((b) => [b.amount, b.cost])])).toEqual([
      [36.67, 3.33, [[33.33, 36.67]]],
      [73.33, 6.67, [[66.67, 73.33]]],
    ]);
  });

  it('a missing quantity is written to the millionth', () => {
    const r = run([op('sell', '2026-03-02', 100, { quantity: 2.5555555 })]);
    expect(r.missing[0].text).toMatch(/Sprzedaż 2,555556 szt\. bez zakupu 2,555556 szt\./);
  });

  it('half a grosz rounds up, a hair below half a złoty still rounds to the next złoty', () => {
    const r = run([
      op('buy', '2026-01-05', -1, { quantity: 1 }),
      op('sell', '2026-03-02', 1.005, { quantity: 1 }),
    ]);
    expect(r.revenue).toBe(1.01);
    expect(roundZl(1.4999999999)).toBe(2);
  });

  it('a loss gives way to older ones until it is more than five years old', () => {
    const loss = (y: number, sold = 0) => [
      op('buy', `${y}-02-01`, -1000, { quantity: 1 }),
      op('sell', `${y}-03-01`, sold, { quantity: 1 }),
    ];
    const gain = (y: number, by: number) => [
      op('buy', `${y}-02-01`, -1000, { quantity: 1 }),
      op('sell', `${y}-03-01`, 1000 + by, { quantity: 1 }),
    ];
    const at = (ops: TaxOp[]) =>
      deductLosses(2025, sales(ops, noInstruments, none), [], RULES_TEST).map((l) => [l.year, l.left]);
    expect(at([...loss(2019), ...loss(2020), ...gain(2024, 500)])).toEqual([[2020, 1000]]);
    expect(at([...loss(2018), ...loss(2020), ...gain(2024, 500)])).toEqual([[2020, 500]]);
  });

  it('a year with less than a złoty of income still takes it from a loss, even its last złoty', () => {
    const at = (ops: TaxOp[]) => deductLosses(2026, sales(ops, noInstruments, none), [], RULES_TEST)[0];
    const lost = [
      op('buy', '2022-02-01', -1001, { quantity: 1 }),
      op('sell', '2022-03-01', 0, { quantity: 1 }),
    ];
    const lastZloty = [
      op('buy', '2023-02-01', -1000, { quantity: 1 }),
      op('sell', '2023-03-01', 2000, { quantity: 1 }),
      op('buy', '2024-02-01', -1, { quantity: 1 }),
      op('sell', '2024-03-01', 2, { quantity: 1 }),
    ];
    expect(at([...lost, ...lastZloty])).toMatchObject({ year: 2022, deducted: 1001, left: 0 });
    const halfZloty = [
      op('buy', '2024-02-01', -1, { quantity: 1 }),
      op('sell', '2024-03-01', 1.5, { quantity: 1 }),
    ];
    expect(at([...lost, ...halfZloty])).toMatchObject({ deducted: 0.5, left: 1000.5 });
  });

  it('a loss of groszy is counted without float noise', () => {
    const ops = [
      op('buy', '2025-02-03', -0.3, { quantity: 1 }),
      op('sell', '2025-03-03', 0.1, { quantity: 1 }),
    ];
    expect(deductLosses(2026, sales(ops, noInstruments, none), [], RULES_TEST)[0]).toMatchObject({
      amount: 0.2,
      left: 0.2,
    });
  });

  it('a typed loss of zero is left out, one of groszy counts, an overspent one has nothing left', () => {
    const typed = (manual: LossEntry[]) =>
      deductLosses(2026, new Map(), manual, RULES_TEST).map((l) => [l.year, l.left]);
    expect(typed([{ year: 2024, amount: 0, deducted: 0 }])).toEqual([]);
    expect(typed([{ year: 2024, amount: 0.5, deducted: 0 }])).toEqual([[2024, 0.5]]);
    expect(typed([{ year: 2024, amount: 1000, deducted: 1200 }])).toEqual([[2024, 0]]);
  });

  it('no question about an uncountable year when there is no income to deduct from', () => {
    const r = run([
      op('buy', '2023-02-01', -1000, { quantity: 1 }),
      op('sell', '2023-03-01', 500, { quantity: 1 }),
      op('sell', '2024-03-01', 100, { quantity: 1, instrumentId: 9 }),
    ]);
    expect(r.missing).toEqual([]);
    expect(r.complete).toBe(true);
  });

  it('only dividends and the tax taken from them count, not fees or refunds', () => {
    const us = { symbol: 'KO.US', instrumentId: 4 };
    const r = run([
      op('fee', '2026-05-15', -3, us),
      op('tax', '2026-05-15', 0.5, us),
      op('dividend', '2026-06-15', 100, { symbol: 'X.ZZ', instrumentId: 7 }),
    ]);
    expect(r.dividends.rows.map((x) => [x.symbol, x.gross, x.withheld])).toEqual([['X.ZZ', 100, 0]]);
    expect(r.dividends.missingTreaty).toEqual([]);
    const zz = { symbol: 'X.ZZ', instrumentId: 7 };
    expect(
      run([op('dividend', '2026-06-15', 10, zz), op('tax', '2026-06-15', -0.5, zz)]).dividends.missingTreaty,
    ).toEqual(['ZZ']);
    expect(
      run([op('dividend', '2026-05-15', 100, us), op('tax', '2026-05-15', -15, us)]).dividends.missingTreaty,
    ).toEqual([]);
  });

  it('a foreign dividend is rounded to the grosz, and a treaty above 19% credits only 19%', () => {
    const rules = { ...RULES_TEST, treaty: { ...RULES_TEST.treaty, XX: { rate: 0.3, url: '' } } };
    const xx = { symbol: 'A.XX', instrumentId: 8, currency: 'USD' };
    const r = pit38(
      [op('dividend', '2026-05-15', 10, xx), op('tax', '2026-05-15', -3, xx)],
      noInstruments,
      tables({ '2026-05-14': 3.33333 }),
      2026,
      [],
      rules,
    );
    expect(r.dividends.rows[0]).toMatchObject({ gross: 33.33, withheld: 10, credit: 6.33 });
  });
});
