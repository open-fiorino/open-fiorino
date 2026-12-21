import { describe, expect, it } from 'vitest';
import { merge, sharesSince } from './merge.js';

const stored = {
  currency: 'USD',
  prices: [
    { date: '2020-01-02', close: 100 },
    { date: '2020-01-03', close: 110 },
    { date: '2020-01-07', close: 120 },
  ],
  splits: [{ date: '2019-05-06', ratio: 2 }],
  dividends: [{ date: '2020-01-03', amount: 4 }],
};

describe('stored quotes with a new answer', () => {
  it('keep every day, also when the answer is shorter or empty', () => {
    expect(merge(stored, { currency: 'USD', prices: [] })).toMatchObject({
      prices: stored.prices,
      splits: stored.splits,
      dividends: stored.dividends,
    });
    const next = merge(stored, {
      currency: 'USD',
      prices: [
        { date: '2020-01-08', close: 130 },
        { date: '2020-01-07', close: 121 },
      ],
      splits: [],
      dividends: [],
    });
    expect(next.prices.map((p) => p.close)).toEqual([100, 110, 121, 130]);
    expect(next.splits).toEqual(stored.splits);
    expect(next.dividends).toEqual(stored.dividends);
  });

  it('are converted by a split that is new, once', () => {
    const split = { date: '2020-01-07', ratio: 4 };
    const answer = { currency: 'USD', prices: [{ date: '2020-01-07', close: 30 }], splits: [split] };
    const next = merge(stored, answer);
    expect(next.prices.map((p) => p.close)).toEqual([25, 27.5, 30]);
    expect(next.dividends).toEqual([{ date: '2020-01-03', amount: 1 }]);
    expect(next.splits).toEqual([...stored.splits, split]);
    // The next answer has the same split, and another source a day later: nothing is converted again.
    for (const date of ['2020-01-07', '2020-01-08']) {
      const again = merge({ currency: 'USD', ...next }, { ...answer, splits: [{ ...split, date }] });
      expect(again).toEqual(next);
    }
  });

  it('move between pence and pounds, and give way to another currency', () => {
    const pence = { ...stored, currency: 'GBp', splits: [] };
    expect(merge(pence, { currency: 'GBP', prices: [] }).prices[0]).toEqual({ date: '2020-01-02', close: 1 });
    const euro = { currency: 'EUR', prices: [{ date: '2020-02-03', close: 5 }] };
    expect(merge(stored, euro)).toEqual({ prices: euro.prices, splits: [], dividends: [] });
    expect(merge({ ...stored, currency: null, prices: [] }, euro).prices).toEqual(euro.prices);
  });

  it('count how many shares one became', () => {
    const splits = [
      { date: '2020-01-07', ratio: 4 },
      { date: '2021-01-07', ratio: 0.5 },
    ];
    expect(['2020-01-06', '2020-01-07', '2021-01-07'].map((d) => sharesSince(splits, d))).toEqual([
      2, 0.5, 1,
    ]);
  });
});
