import { expect, it } from 'vitest';
import { fromSource, isKnownMarket, MARKET_CODES, marketCurrency, toSource } from './symbols.js';

const toYahoo = (s: string) => toSource('yahoo', s);
const fromYahoo = (s: string) => fromSource('yahoo', s);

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

it('knows how each source writes every market, and which markets it does not list', () => {
  const written = (source: 'yahoo' | 'eodhd') =>
    Object.fromEntries(MARKET_CODES.map((m) => [m, toSource(source, `X.${m}`)]));
  const same = {
    FR: 'X.PA',
    NL: 'X.AS',
    ES: 'X.MC',
    PT: 'X.LS',
    BE: 'X.BR',
    AT: 'X.VI',
    FI: 'X.HE',
    IE: 'X.IR',
    CH: 'X.SW',
    DK: 'X.CO',
    SE: 'X.ST',
    NO: 'X.OL',
    CZ: 'X.PR',
  };
  expect(written('yahoo')).toEqual({ ...same, PL: 'X.WA', US: 'X', DE: 'X.DE', UK: 'X.L', IT: 'X.MI' });
  expect(written('eodhd')).toEqual({
    ...same,
    PL: 'X.WAR',
    US: 'X.US',
    DE: 'X.XETRA',
    UK: 'X.LSE',
    IT: null,
  });
  for (const source of ['yahoo', 'eodhd'] as const)
    for (const [market, theirs] of Object.entries(written(source)))
      if (theirs) expect(fromSource(source, theirs), `${source} ${market}`).toBe(`X.${market}`);
  expect(toSource('eodhd', 'FB.US')).toBe('META.US');
  expect(toSource('eodhd', 'BRK.B.US')).toBe('BRK-B.US');
  expect(fromSource('eodhd', 'AAPL.BA')).toBeNull();
  expect(toSource('off', 'CDR.PL')).toBeNull();
  expect(isKnownMarket('X.IT')).toBe(true);
});
