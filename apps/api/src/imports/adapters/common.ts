import type { Cell } from '../sheets.js';
import { toYahoo } from '../../prices/symbols.js';
import type { OpType } from './adapter.js';

export const parseNumber = (c: Cell | undefined): number => {
  if (typeof c === 'number') return c;
  let s = String(c ?? '').replace(/[\s ]/g, '');
  if (!s) return NaN;
  if (s.includes(',') && s.includes('.')) {
    s =
      s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else s = s.replace(',', '.');
  return Number(s);
};

export function parseTime(c: Cell | undefined): string | null {
  if (typeof c === 'number') {
    if (!(c > 20_000 && c < 80_000)) return null;
    return new Date(Math.round((c - 25_569) * 86_400) * 1000).toISOString().slice(0, 19);
  }
  const s = String(c ?? '').trim();
  const iso = /^(\d{4})[-/.](\d{2})[-/.](\d{2})(?:[T ](\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  const dmy = /^(\d{1,2})[./-](\d{1,2})[./-](\d{4})(?:[T ]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/.exec(s);
  const p = iso ?? (dmy && [dmy[0], dmy[3], dmy[2], dmy[1], ...dmy.slice(4)]);
  if (!p) return null;
  const two = (x?: string) => (x ?? '0').padStart(2, '0');
  const out = `${p[1]}-${two(p[2])}-${two(p[3])}T${two(p[4])}:${two(p[5])}:${two(p[6])}`;
  const d = new Date(`${out}Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 19) !== out ? null : out;
}

/** Kind of a cash operation from its Polish or English name; taxes and fees first, they may name the trade. */
export function classify(raw: string, amount: number): OpType {
  const t = raw.toLowerCase();
  if (/withholding|\bwht\b|\btax\b|podat/.test(t)) return 'tax';
  if (/commission|\bfee\b|prowizj|opłat/.test(t)) return 'fee';
  if (/purchase|zakup|kupno|^k$/.test(t)) return 'buy';
  if (/\bsale\b|\bsell\b|sprzeda|^s$/.test(t)) return 'sell';
  if (/dividen|dywidend/.test(t)) return 'dividend';
  if (/interest|odsetk|kupon/.test(t)) return 'interest';
  if (/deposit|withdraw|transfer|wpłat|wypłat|przelew/.test(t)) return amount < 0 ? 'withdrawal' : 'deposit';
  return 'other';
}

/** Id for a row without one: the same row in the same file always gets the same id. */
export function rowIds() {
  const seen = new Map<string, number>();
  return (...parts: (string | number | null)[]) => {
    const base = parts.map((p) => p ?? '').join('|');
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return `row:${base}|${n}`;
  };
}

const CURRENCY_MARKET: Record<string, string> = { PLN: 'PL', USD: 'US', EUR: 'DE', GBP: 'UK' };

function marketOfIsin(isin?: string | null): string | null {
  const country = /^([A-Z]{2})[A-Z0-9]{9}\d$/.exec(isin?.trim().toUpperCase() ?? '')?.[1];
  const market = country === 'GB' ? 'UK' : country;
  return market && toYahoo(`X.${market}`) ? market : null;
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
