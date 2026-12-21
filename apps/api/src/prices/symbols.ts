/** Sources of share prices the administrator may choose; `off` asks nobody. */
export const SOURCES = ['off', 'yahoo', 'eodhd'] as const;
export type SourceId = (typeof SOURCES)[number];
type Asked = Exclude<SourceId, 'off'>;

/**
 * Market suffix of our symbols (`CDR.PL`) -> how each source writes it and the usual quote currency. `null`: the source
 * does not list that market, or a market mixes currencies.
 */
const MARKETS: Record<string, { currency: string | null } & Record<Asked, string | null>> = {
  PL: { yahoo: '.WA', eodhd: '.WAR', currency: 'PLN' },
  US: { yahoo: '', eodhd: '.US', currency: 'USD' },
  DE: { yahoo: '.DE', eodhd: '.XETRA', currency: 'EUR' },
  UK: { yahoo: '.L', eodhd: '.LSE', currency: null },
  FR: { yahoo: '.PA', eodhd: '.PA', currency: 'EUR' },
  NL: { yahoo: '.AS', eodhd: '.AS', currency: 'EUR' },
  ES: { yahoo: '.MC', eodhd: '.MC', currency: 'EUR' },
  IT: { yahoo: '.MI', eodhd: null, currency: 'EUR' },
  PT: { yahoo: '.LS', eodhd: '.LS', currency: 'EUR' },
  BE: { yahoo: '.BR', eodhd: '.BR', currency: 'EUR' },
  AT: { yahoo: '.VI', eodhd: '.VI', currency: 'EUR' },
  FI: { yahoo: '.HE', eodhd: '.HE', currency: 'EUR' },
  IE: { yahoo: '.IR', eodhd: '.IR', currency: 'EUR' },
  CH: { yahoo: '.SW', eodhd: '.SW', currency: 'CHF' },
  DK: { yahoo: '.CO', eodhd: '.CO', currency: 'DKK' },
  SE: { yahoo: '.ST', eodhd: '.ST', currency: 'SEK' },
  NO: { yahoo: '.OL', eodhd: '.OL', currency: 'NOK' },
  CZ: { yahoo: '.PR', eodhd: '.PR', currency: 'CZK' },
};

/** Symbols of a source that do not follow from ours: a new ticker, or a listing that still has the history. */
const RENAMED: Record<Asked, Record<string, string>> = {
  yahoo: {
    'FB.US': 'META',
    // Left Amsterdam after the takeover; London keeps the prices in euro.
    'INPST.NL': '0A6K.IL',
  },
  eodhd: { 'FB.US': 'META.US' },
};

/** Markets whose shares the app knows, by the suffix of our symbols. */
export const MARKET_CODES = Object.keys(MARKETS);

export const cleanSymbol = (s: string) => s.trim().toUpperCase().replace(/_\d+$/, '');

/** Our symbol of a share of a market the app knows, in its two parts. */
const partsOf = (symbol: string) => {
  const m = /^(.+)\.([A-Z]{2})$/.exec(cleanSymbol(symbol));
  return m && Object.hasOwn(MARKETS, m[2]!) ? { ticker: m[1]!, market: m[2]! } : null;
};
export const isKnownMarket = (symbol: string) => partsOf(symbol) !== null;

/** How `source` writes our symbol; null when it does not list that market. */
export function toSource(source: SourceId, symbol: string): string | null {
  if (source === 'off') return null;
  const renamed = RENAMED[source][cleanSymbol(symbol)];
  if (renamed) return renamed;
  const parts = partsOf(symbol);
  const suffix = parts && MARKETS[parts.market]![source];
  return typeof suffix === 'string' ? parts!.ticker.replace(/[. ]/g, '-') + suffix : null;
}

/** Our symbol for one written the way of `source`; null for a market the app does not know. */
export function fromSource(source: SourceId, symbol: string): string | null {
  if (source === 'off') return null;
  const m = /^(.+?)(\.[A-Z]{1,5})?$/.exec(symbol.toUpperCase());
  const market = m && MARKET_CODES.find((k) => MARKETS[k]![source] === (m[2] ?? ''));
  return market ? `${m[1]!.replace(/-/g, '.')}.${market}` : null;
}

/** Quote currency known from the market alone; null when the market mixes several. */
export function marketCurrency(symbol: string): string | null {
  const parts = partsOf(symbol);
  return parts && MARKETS[parts.market]!.currency;
}
