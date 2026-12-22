import { rowRefs } from '@openfiorino/integrations';
import { isKnownMarket } from '../../prices/symbols.js';

export { classify, parseNumber, parseTime } from '@openfiorino/integrations';
/** Id for a row without one: the same row in the same file always gets the same id. */
export const rowIds = rowRefs;

const CURRENCY_MARKET: Record<string, string> = { PLN: 'PL', USD: 'US', EUR: 'DE', GBP: 'UK' };

function marketOfIsin(isin?: string | null): string | null {
  const country = /^([A-Z]{2})[A-Z0-9]{9}\d$/.exec(isin?.trim().toUpperCase() ?? '')?.[1];
  const market = country === 'GB' ? 'UK' : country;
  return market && isKnownMarket(`X.${market}`) ? market : null;
}

/**
 * Our symbol (`NAME.MARKET`) for a broker's own label: the market from the ISIN country, else from the
 * trade currency. A label that already has a market suffix stays.
 */
export function symbolOf(label: string, isin?: string | null, currency?: string | null): string | null {
  const s = label.trim().toUpperCase().replace(/\s+/g, '');
  if (!s) return null;
  if (/\.[A-Z]{2,3}$/.test(s)) return s;
  const market = marketOfIsin(isin) ?? (currency && CURRENCY_MARKET[currency.trim().toUpperCase()]) ?? 'PL';
  return `${s}.${market}`;
}
