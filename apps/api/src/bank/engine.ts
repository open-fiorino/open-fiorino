import { createHash } from 'node:crypto';

export const DEFAULT_CATEGORIES = [
  'Jedzenie i zakupy',
  'Restauracje',
  'Transport',
  'Mieszkanie i rachunki',
  'Zdrowie',
  'Rozrywka',
  'Subskrypcje',
  'Ubrania',
  'Dzieci',
  'Prezenty',
  'Wynagrodzenie',
  'Inne',
] as const;

/** Starting rules, written down per user so they can be changed like any other. */
export const DEFAULT_RULES: [pattern: string, category: (typeof DEFAULT_CATEGORIES)[number]][] = [
  ['biedronka', 'Jedzenie i zakupy'],
  ['lidl', 'Jedzenie i zakupy'],
  ['zabka', 'Jedzenie i zakupy'],
  ['kaufland', 'Jedzenie i zakupy'],
  ['carrefour', 'Jedzenie i zakupy'],
  ['auchan', 'Jedzenie i zakupy'],
  ['dino', 'Jedzenie i zakupy'],
  ['netto', 'Jedzenie i zakupy'],
  ['stokrotka', 'Jedzenie i zakupy'],
  ['orlen', 'Transport'],
  ['circle k', 'Transport'],
  ['shell', 'Transport'],
  ['uber', 'Transport'],
  ['bolt', 'Transport'],
  ['pkp', 'Transport'],
  ['jakdojade', 'Transport'],
  ['rossmann', 'Zdrowie'],
  ['apteka', 'Zdrowie'],
  ['netflix', 'Subskrypcje'],
  ['spotify', 'Subskrypcje'],
  ['mcdonalds', 'Restauracje'],
  ['kfc', 'Restauracje'],
  ['pyszne', 'Restauracje'],
  ['restauracja', 'Restauracje'],
  ['pizzeria', 'Restauracje'],
  ['kawiarnia', 'Restauracje'],
  ['czynsz', 'Mieszkanie i rachunki'],
  ['wspolnota mieszkaniowa', 'Mieszkanie i rachunki'],
  ['spoldzielnia mieszkaniowa', 'Mieszkanie i rachunki'],
  ['rata kredytu', 'Mieszkanie i rachunki'],
  ['tauron', 'Mieszkanie i rachunki'],
  ['pge', 'Mieszkanie i rachunki'],
  ['pgnig', 'Mieszkanie i rachunki'],
  ['enea', 'Mieszkanie i rachunki'],
  ['energa', 'Mieszkanie i rachunki'],
  ['ztm', 'Transport'],
  ['mpk', 'Transport'],
  ['hebe', 'Zdrowie'],
  ['cinema city', 'Rozrywka'],
  ['multikino', 'Rozrywka'],
  ['zara', 'Ubrania'],
  ['reserved', 'Ubrania'],
  ['ccc', 'Ubrania'],
  ['wynagrodzenie', 'Wynagrodzenie'],
];

/** Lower case, no Polish marks, letters and digits separated by single spaces. */
export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    .replace(/ł/g, 'l')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export interface RowLike {
  date: string;
  amount: number;
  description: string;
  counterparty: string;
}

export const fingerprint = (r: RowLike): string =>
  createHash('sha1')
    .update(
      [r.date, r.amount.toFixed(2), normalizeText(r.description), normalizeText(r.counterparty)].join('|'),
    )
    .digest('hex');

/**
 * Numbers identical rows within one file 1, 2, 3…, so a second upload of the same file finds every
 * row again, while two real identical payments on one day stay two rows.
 */
export function withOccurrence<T extends RowLike>(
  rows: T[],
): (T & { fingerprint: string; occurrence: number })[] {
  const seen = new Map<string, number>();
  return rows.map((r) => {
    const fp = fingerprint(r);
    const n = (seen.get(fp) ?? 0) + 1;
    seen.set(fp, n);
    return { ...r, fingerprint: fp, occurrence: n };
  });
}

const GENERIC = new Set([
  'przelew',
  'platnosc',
  'karta',
  'karty',
  'zakup',
  'blik',
  'transakcja',
  'operacja',
  'zlecenie',
  'stale',
  'na',
  'do',
  'z',
  'w',
  'od',
  'dla',
  'i',
  'pln',
  'eur',
  'usd',
]);

/** A rule pattern for "always like this": the first one or two telling words, before any number. */
export function suggestPattern(description: string, counterparty: string): string {
  const words: string[] = [];
  for (const w of normalizeText(counterparty || description).split(' ')) {
    if (!w || GENERIC.has(w)) continue;
    if (/\d/.test(w)) {
      if (words.length) break;
      continue;
    }
    words.push(w);
    if (words.length === 2) break;
  }
  return words.join(' ') || normalizeText(description).slice(0, 40);
}

export interface Rule {
  id: number;
  pattern: string;
  categoryId: number;
}

/** The longest matching pattern wins; between equal lengths, the newer rule. */
export function categorize(description: string, counterparty: string, rules: Rule[]): number | null {
  const text = ` ${normalizeText(`${description} ${counterparty}`)} `;
  let best: Rule | null = null;
  for (const r of rules) {
    const p = normalizeText(r.pattern);
    if (!p || !text.includes(` ${p} `)) continue;
    if (!best || p.length > best.pattern.length || (p.length === best.pattern.length && r.id > best.id)) {
      best = { ...r, pattern: p };
    }
  }
  return best?.categoryId ?? null;
}

export interface TransferCandidate {
  id: number;
  accountId: number;
  date: string;
  amount: number;
  counterAccount: string;
}

const DAY = 86_400_000;
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY;

/**
 * Money moved between one's own accounts: a row whose other side is an own account number, or an
 * outflow and an inflow of the same amount in two own accounts at most 3 days apart.
 */
export function findTransfers(rows: TransferCandidate[], ownNumbers: Map<number, string>): Set<number> {
  const out = new Set<number>();
  const numbers = new Map([...ownNumbers].filter(([, n]) => n).map(([id, n]) => [n, id]));
  for (const r of rows) {
    const other = numbers.get(r.counterAccount);
    if (other !== undefined && other !== r.accountId) out.add(r.id);
  }
  const inflows = rows.filter((r) => r.amount > 0);
  const outflows = rows
    .filter((r) => r.amount < 0)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const used = new Set<number>();
  for (const o of outflows) {
    let match: TransferCandidate | undefined;
    for (const i of inflows) {
      if (used.has(i.id) || i.accountId === o.accountId || Math.abs(i.amount + o.amount) > 0.001) continue;
      const gap = days(i.date, o.date);
      if (gap > 3) continue;
      if (!match || gap < days(match.date, o.date)) match = i;
    }
    if (match) {
      used.add(match.id);
      out.add(o.id).add(match.id);
    }
  }
  return out;
}
