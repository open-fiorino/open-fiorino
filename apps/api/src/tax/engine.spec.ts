import { describe, expect, it } from 'vitest';
import type { EngineInstrument } from '../investments/engine.js';
import {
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

  it('finds a year', () => {
    expect(rulesFor(RULES[0].year)).toBe(RULES[0]);
    expect(rulesFor(1999)).toBeUndefined();
  });
});
