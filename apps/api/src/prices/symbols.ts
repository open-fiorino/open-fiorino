/** Market suffix of our symbols (`CDR.PL`) -> Yahoo suffix and the usual quote currency. */
const MARKETS: Record<string, [string, string | null]> = {
  PL: ['.WA', 'PLN'],
  US: ['', 'USD'],
  DE: ['.DE', 'EUR'],
  UK: ['.L', null],
  FR: ['.PA', 'EUR'],
  NL: ['.AS', 'EUR'],
  ES: ['.MC', 'EUR'],
  IT: ['.MI', 'EUR'],
  PT: ['.LS', 'EUR'],
  BE: ['.BR', 'EUR'],
  AT: ['.VI', 'EUR'],
  FI: ['.HE', 'EUR'],
  IE: ['.IR', 'EUR'],
  CH: ['.SW', 'CHF'],
  DK: ['.CO', 'DKK'],
  SE: ['.ST', 'SEK'],
  NO: ['.OL', 'NOK'],
  CZ: ['.PR', 'CZK'],
};

/** Yahoo symbols that do not follow from ours: a new ticker, or a listing that still has the history. */
const RENAMED: Record<string, string> = {
  'FB.US': 'META',
  // Left Amsterdam after the takeover; London keeps the prices in euro.
  'INPST.NL': '0A6K.IL',
};

/** Markets whose shares the app knows, by the suffix of our symbols. */
export const MARKET_CODES = Object.keys(MARKETS);

export const cleanSymbol = (s: string) => s.trim().toUpperCase().replace(/_\d+$/, '');

export function toYahoo(symbol: string): string | null {
  const s = cleanSymbol(symbol);
  if (RENAMED[s]) return RENAMED[s];
  const m = /^(.+)\.([A-Z]{2})$/.exec(s);
  const market = m && MARKETS[m[2]];
  if (!market) return null;
  return m[1].replace(/[. ]/g, '-') + market[0];
}

/** Quote currency known from the market alone; null when the market mixes several. */
export function marketCurrency(symbol: string): string | null {
  return MARKETS[/\.([A-Z]{2})$/.exec(cleanSymbol(symbol))?.[1] ?? '']?.[1] ?? null;
}

export function fromYahoo(symbol: string): string | null {
  const m = /^(.+?)(\.[A-Z]{1,2})?$/.exec(symbol.toUpperCase());
  const market = m && Object.keys(MARKETS).find((k) => MARKETS[k][0] === (m[2] ?? ''));
  return market ? `${m[1].replace(/-/g, '.')}.${market}` : null;
}
