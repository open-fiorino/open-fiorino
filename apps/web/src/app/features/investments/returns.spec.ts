import { describe, expect, it } from 'vitest';
import type { Series } from './model';
import { falls } from './falls';
import { growthLine, marketResult, rangeResult, shareOf, timeWeighted } from './returns';

interface Day {
  value: number;
  buy?: number;
  /** Money from sales and dividends. */
  out?: number;
  level?: number;
  index?: number;
}

/** A series from what happened each day; money taken out counts as income, which the formulas treat alike. */
function series(days: Day[]): Series {
  let bought = 0;
  let out = 0;
  const rows = days.map((d) => {
    const level = d.level ?? 1;
    bought += (d.buy ?? 0) / level;
    out += (d.out ?? 0) / level;
    return { bought: bought * level, out: out * level };
  });
  return {
    real: days.some((d) => d.level),
    currency: 'PLN',
    dates: days.map((_, i) => `2026-01-${String(i + 1).padStart(2, '0')}`),
    value: days.map((d) => d.value),
    cost: rows.map((r) => r.bought),
    realized: days.map(() => 0),
    income: rows.map((r) => r.out),
    bought: rows.map((r) => r.bought),
    stated: days.map(() => 0),
    level: days.some((d) => d.level) ? days.map((d) => d.level ?? 1) : null,
    trades: [],
    periods: { total: [], open: [] },
    estimated: [],
    cash: null,
    paid: null,
    flows: [],
    unpaid: [],
    market: { symbol: 'F', name: 'F', values: null, index: days.map((d) => d.index ?? null) },
  };
}
const share = (s: Series, from = 0) => {
  const r = rangeResult(s, from);
  return shareOf(r.gain.at(-1)!, r.capital.at(-1)!);
};

/** Buy for 1000, sell for 1000, buy something else, earn 100. */
const REINVESTED = series([
  { value: 1000, buy: 1000 },
  { value: 0, out: 1000 },
  { value: 1000, buy: 1000 },
  { value: 1100 },
]);

describe('result against own money', () => {
  it('counts money put into the next purchase once', () => {
    expect(share(REINVESTED)).toBeCloseTo(0.1, 10);
  });

  it('is the textbook (end - start - payment) / (start + payment) when money comes in', () => {
    const s = series([{ value: 800, buy: 800 }, { value: 1000 }, { value: 1500, buy: 500 }, { value: 1650 }]);
    const r = rangeResult(s, 1);
    expect(r.gain).toEqual([0, 0, 150]);
    expect(shareOf(r.gain[2]!, r.capital[2]!)).toBeCloseTo((1650 - 1000 - 500) / (1000 + 500), 10);
  });

  it('starts a stretch from its own start and keeps earlier results out', () => {
    const s = series([{ value: 100, buy: 100 }, { value: 200 }, { value: 220 }]);
    expect(share(s)).toBeCloseTo(1.2, 10);
    expect(share(s, 1)).toBeCloseTo(0.1, 10);
  });

  it('does not shrink the base when money is taken out', () => {
    const s = series([
      { value: 1000, buy: 1000 },
      { value: 600, out: 500 },
    ]);
    expect(share(s)).toBeCloseTo(0.1, 10);
  });

  it('after inflation is (1 + nominal) / (1 + inflation) - 1', () => {
    const s = series([
      { value: 50, buy: 50, level: 0.9 },
      { value: 100, buy: 50, level: 1 },
      { value: 110, level: 1.03 },
    ]);
    expect(share(s, 1)).toBeCloseTo(1.1 / 1.03 - 1, 10);
    expect(timeWeighted(s, 1)).toBeCloseTo(1.1 / 1.03 - 1, 10);
  });

  it('leaves out accounts known only by a stated value', () => {
    const s = series([{ value: 1100, buy: 1000 }, { value: 1200 }]);
    s.value = s.value.map((v) => v + 5000);
    s.cost = s.cost.map((v) => v + 5000);
    s.stated = [5000, 5000];
    expect(share(s)).toBeCloseTo(0.2, 10);
    expect(timeWeighted(s, 0)).toBeCloseTo(0.2, 10);
  });

  it('is zero without money', () => {
    expect(shareOf(5, 0)).toBe(0);
  });
});

describe('time-weighted return', () => {
  it('matches the worked example of the Portfolio Performance manual', () => {
    const s = series([
      { value: 177.94, buy: 177.94 },
      { value: 160.26 },
      { value: 264.57, buy: 84 },
      { value: 426.82, buy: 67 },
    ]);
    expect(timeWeighted(s, 0)).toBeCloseTo(0.2558, 3);
  });

  it('matches a CFA preparation example: 8.7% a year', () => {
    const s = series([
      { value: 200, buy: 200 },
      { value: 220, out: 3 },
      { value: 440, buy: 220 },
      { value: 460, out: 6 },
    ]);
    expect(Math.sqrt(1 + timeWeighted(s, 0)) - 1).toBeCloseTo(0.087, 3);
  });

  it('does not move with payments', () => {
    expect(timeWeighted(REINVESTED, 0)).toBeCloseTo(0.1, 10);
    const late = series([{ value: 100, buy: 100 }, { value: 110 }, { value: 10_110, buy: 10_000 }]);
    expect(timeWeighted(late, 0)).toBeCloseTo(0.1, 10);
  });

  it('survives days with nothing held', () => {
    const s = series([
      { value: 100, buy: 100 },
      { value: 0, out: 120 },
      { value: 0 },
      { value: 50, buy: 50 },
    ]);
    expect(timeWeighted(s, 0)).toBeCloseTo(0.2, 10);
  });
});

describe('the market with the same payments', () => {
  const fund = series([
    { value: 100, buy: 100, index: 10 },
    { value: 120, index: 12 },
    { value: 180, buy: 60, index: 12 },
    { value: 270, index: 18 },
  ]);

  it('is the portfolio itself when it holds only that fund, in every stretch', () => {
    for (const from of [0, 1, 2]) {
      const m = marketResult(fund, from)!;
      const own = rangeResult(fund, from);
      m.gain.forEach((x, i) => expect(x).toBeCloseTo(own.gain[i]!, 10));
      expect(m.rate).toBeCloseTo(timeWeighted(fund, from), 10);
    }
  });

  it('ends as the sum of payments times the growth of the index', () => {
    // Long and Nickels: 100 * 18/10 + 60 * 18/12, less the 160 paid in.
    expect(marketResult(fund, 0)!.gain.at(-1)).toBeCloseTo(100 * 1.8 + 60 * 1.5 - 160, 10);
  });

  it('sells no more of the fund than there is', () => {
    const s = series([
      { value: 100, buy: 100, index: 10 },
      { value: 0, index: 10 },
      { value: 0, index: 20 },
    ]);
    s.cost = [100, 0, 0];
    s.realized = [0, 400, 400];
    expect(marketResult(s, 0)!.gain).toEqual([0, 0, 0]);
  });

  it('is missing while the fund has no price at the start', () => {
    expect(marketResult(series([{ value: 1, buy: 1 }]), 0)).toBeNull();
    expect(marketResult({ ...fund, market: null }, 0)).toBeNull();
  });
});

describe('growth day by day', () => {
  it('ends where the return of the whole stretch does, also after inflation', () => {
    const s = series([
      { value: 1000, buy: 1000 },
      { value: 1300, buy: 200, level: 1.01 },
      { value: 900, out: 300, level: 1.02 },
      { value: 950, level: 1.02 },
    ]);
    expect(growthLine(s)).toHaveLength(4);
    expect(growthLine(s).at(-1)! - 1).toBeCloseTo(timeWeighted(s, 0), 12);
  });

  it('a payment in or out during a fall does not change its depth or its days', () => {
    const plain = series([{ value: 1000, buy: 1000 }, { value: 800 }, { value: 600 }, { value: 1000 }]);
    const paid = series([
      { value: 1000, buy: 1000 },
      { value: 800 },
      { value: 1350, buy: 1000 },
      { value: 2250 },
    ]);
    const taken = series([
      { value: 1000, buy: 1000 },
      { value: 400, out: 400 },
      { value: 300 },
      { value: 500 },
    ]);
    const of = (s: Series) => falls(s.dates, growthLine(s));
    const [fall] = of(plain);
    expect(fall!.depth).toBeCloseTo(0.4, 12);
    for (const s of [paid, taken]) {
      expect(of(s)).toHaveLength(1);
      expect(of(s)[0]!.depth).toBeCloseTo(0.4, 12);
      expect({ ...of(s)[0], depth: 0 }).toEqual({ ...fall, depth: 0 });
    }
  });

  it('prices going up alone are a fall after inflation', () => {
    const s = series([
      { value: 1000, buy: 1000, level: 1 },
      { value: 1000, level: 1.25 },
    ]);
    expect(falls(s.dates, growthLine(s))[0]!.depth).toBeCloseTo(0.2, 12);
  });
});
