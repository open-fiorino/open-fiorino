import { expect, it } from 'vitest';
import { withTyped } from './investments.service.js';

const fx = (c: string) => ({ PLN: 1, USD: 4, GBP: 5 })[c]!;
const typed = (date: string, price: number, currency = 'USD') => ({ date, price, currency });

it('typed prices fill days without a quote and never replace one', () => {
  const share = {
    id: 1,
    currency: 'USD',
    prices: [
      { date: '2026-01-02', close: 10 },
      { date: '2026-01-05', close: 11 },
    ],
    splits: [{ date: '2026-01-05', ratio: 2 }],
  };
  expect(withTyped(share, [], fx)).toBe(share.prices);
  expect(withTyped(share, [typed('2026-01-02', 99)], fx)).toBe(share.prices);
  expect(withTyped(share, [typed('2026-01-03', 20), typed('2026-01-06', 12)], fx)).toEqual([
    share.prices[0],
    // Before the split one share was two of today's.
    { date: '2026-01-03', close: 10, typed: true },
    share.prices[1],
    { date: '2026-01-06', close: 12, typed: true },
  ]);
});

it('typed prices follow the currency of the quotes', () => {
  const pence = { id: 1, currency: 'GBp', prices: [], splits: [] };
  expect(withTyped(pence, [typed('2026-01-02', 4.5, 'GBP')], fx)[0]!.close).toBeCloseTo(450);
  const zloty = { id: 1, currency: 'PLN', prices: [], splits: [] };
  expect(withTyped(zloty, [typed('2026-01-02', 10)], fx)[0]!.close).toBe(40);
});
