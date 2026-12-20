import type { Cell, OperationType } from './format.js';

/** Half away from zero; toPrecision drops float noise such as 1.005 * 100 = 100.49999999999999. */
export const round2 = (x: number): number =>
  (Math.sign(x) * Math.round(Number((Math.abs(x) * 100).toPrecision(15)))) / 100 || 0;

export const parseNumber = (c: Cell | undefined): number => {
  if (typeof c === 'number') return c;
  let s = String(c ?? '')
    .replace(/\s/g, '')
    .replace(/^[\u2212\u2013]/, '-');
  if (!s) return NaN;
  if (s.includes(',') && s.includes('.')) {
    s =
      s.lastIndexOf(',') > s.lastIndexOf('.') ? s.replace(/\./g, '').replace(',', '.') : s.replace(/,/g, '');
  } else s = s.replace(',', '.');
  return Number(s);
};

/** `YYYY-MM-DDTHH:MM:SS` from a text in Polish or ISO order or from a spreadsheet date; null when it is none. */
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
export function classify(
  raw: string,
  amount: number,
): Extract<
  OperationType,
  'tax' | 'fee' | 'buy' | 'sell' | 'dividend' | 'interest' | 'deposit' | 'withdrawal' | 'other'
> {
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

/** Ref of a row without a number of its own: the same row in the same file always gets the same one. */
export function rowRefs() {
  const seen = new Map<string, number>();
  return (...parts: (string | number | null)[]) => {
    const base = parts.map((p) => p ?? '').join('|');
    const n = seen.get(base) ?? 0;
    seen.set(base, n + 1);
    return `row:${base}|${n}`;
  };
}

export const textOf = (c: Cell | undefined) => String(c ?? '').trim();

/** For comparing headers and titles: lower case, no Polish letters, no `#` or trailing colon. */
export const fold = (c: Cell | undefined) =>
  String(c ?? '')
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/^#/, '')
    .replace(/:$/, '')
    .replace(/\s+/g, ' ')
    .trim();

/** Name of a bond listed on Catalyst: the issuer, then the month and year of redemption, e.g. `ABC0628`. */
export const isListedBond = (name: string) => /^[A-Z0-9]{2,3}(0[1-9]|1[0-2])\d{2}$/i.test(name.trim());

/**
 * The security a short label means, e.g. `FORESTX` for `FOREST`: the same name, else the only one that
 * begins it or that it begins. Null when none or several fit.
 */
export function sameSecurity<T extends { name: string }>(label: string, known: T[]): T | null {
  const key = (s: string) => s.toUpperCase().replace(/[^A-Z0-9]/g, '');
  const l = key(label);
  const exact = known.find((k) => key(k.name) === l);
  if (exact) return exact;
  const near = known.filter((k) => {
    const n = key(k.name);
    return Math.min(n.length, l.length) >= 4 && (n.startsWith(l) || l.startsWith(n));
  });
  return near.length === 1 ? near[0] : null;
}
