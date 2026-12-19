import { expect, it } from 'vitest';
import { fromYahoo, marketCurrency, toYahoo } from './symbols.js';

it('maps our market symbols to the price source and back', () => {
  expect(['CDR.PL', 'AAPL.US', 'BRK.B.US', 'VWCE.DE', 'CSPX.UK', 'FB.US', 'US500'].map(toYahoo)).toEqual([
    'CDR.WA',
    'AAPL',
    'BRK-B',
    'VWCE.DE',
    'CSPX.L',
    'META',
    null,
  ]);
  expect(['CDR.WA', 'AAPL', 'BRK-B', 'VWCE.DE', '7203.T'].map(fromYahoo)).toEqual([
    'CDR.PL',
    'AAPL.US',
    'BRK.B.US',
    'VWCE.DE',
    null,
  ]);
  expect(marketCurrency('CSPX.UK')).toBeNull();
});
