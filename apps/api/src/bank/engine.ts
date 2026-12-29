import { createHash } from 'node:crypto';
import { grosze } from '../common/money.js';
import { inLanguage, LANGUAGES, ownAmount, type TextKey, tr } from '../i18n/texts.js';
import { phraseFinder } from './phrases.js';

/**
 * Categories every home starts with: one for each starting envelope, fixed payments and income. The key stays with the
 * category when it is renamed, so companies of the shared list (`companies.json`) still find it.
 */
export const STARTING_CATEGORIES = {
  food: 'bank.startFood',
  eatingOut: 'bank.startEatingOut',
  transport: 'bank.startTransport',
  shopping: 'bank.startShopping',
  health: 'bank.startHealth',
  fun: 'bank.startFun',
  children: 'bank.startChildren',
  fixed: 'bank.startFixed',
  income: 'bank.startIncome',
} as const satisfies Record<string, TextKey>;
export type CategoryKey = keyof typeof STARTING_CATEGORIES;
export const STARTING_KEYS = Object.keys(STARTING_CATEGORIES) as CategoryKey[];
/** The name a starting category gets: in the language of the person who creates it. */
export const startingName = (key: CategoryKey): string => tr(STARTING_CATEGORIES[key]);
/** Every name a starting category may have, in any language. */
export const startingNames = (): string[] =>
  LANGUAGES.flatMap((lang) => inLanguage(lang, () => STARTING_KEYS.map(startingName)));

/** Categories homes started with before an envelope was one category; they last until the home joins them. */
export const EARLIER_CATEGORIES = {
  home: 'Mieszkanie i rachunki',
  subscriptions: 'Subskrypcje',
  clothes: 'Ubrania',
  gifts: 'Prezenty',
  other: 'Inne',
} as const;
export type EarlierKey = keyof typeof EARLIER_CATEGORIES;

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
 * row again, while two real identical payments on one day stay two rows. A row an earlier version described
 * otherwise (`formerly`) also gets the key it was saved or removed under then.
 */
export function withOccurrence<T extends RowLike & { formerly?: string }>(
  rows: T[],
): (T & {
  fingerprint: string;
  occurrence: number;
  formerFingerprint?: string;
  formerOccurrence?: number;
})[] {
  const count = () => {
    const seen = new Map<string, number>();
    return (fp: string) => {
      const n = (seen.get(fp) ?? 0) + 1;
      seen.set(fp, n);
      return n;
    };
  };
  const [now, then] = [count(), count()];
  return rows.map((r) => {
    const fp = fingerprint(r);
    const was = fingerprint({ ...r, description: r.formerly ?? r.description });
    const [occurrence, before] = [now(fp), then(was)];
    return {
      ...r,
      fingerprint: fp,
      occurrence,
      ...(r.formerly === undefined ? {} : { formerFingerprint: was, formerOccurrence: before }),
    };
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

/** What every rule and company is looked for in. */
export const searchable = (description: string, counterparty: string) =>
  normalizeText(`${description} ${counterparty}`);

/** The rule for a text: the longest pattern wins; between equal lengths, the newer rule. */
export const ruleFinder = (rules: Rule[]) =>
  phraseFinder(
    [...rules]
      .sort((a, b) => a.id - b.id)
      .map((r) => ({ words: normalizeText(r.pattern), value: r.categoryId })),
  );

export interface TransferCandidate {
  id: number;
  accountId: number;
  date: string;
  amount: number;
  counterAccount: string;
  /** Already a transfer to this account, waiting for its other side to come. */
  waitsFor?: number;
}

const DAY = 86_400_000;
const days = (a: string, b: string) => Math.abs(Date.parse(a) - Date.parse(b)) / DAY;
const opposite = (a: number, b: number) => Math.abs(a + b) <= 0.001;

export interface OwnAccount {
  id: number;
  number: string;
  owner: number | null;
  /** The home and each business keep separate books; only a choice by hand pairs across them. */
  book?: string;
}

/** The account on the other side of a transfer, and the row there when it is in the app. */
export interface TransferSide {
  account: number;
  partner: number | null;
}

/**
 * Money moved between one's own accounts: a row whose other side is an own account number, or an
 * outflow and an inflow of the same amount in two own accounts of one book at most 3 days apart.
 * Several people may keep accounts with one number; the other side is then the account of the same owner,
 * else the oldest one. A row that `waitsFor` an account takes only an equal row of that account.
 * Returns transaction id -> its other side; a waiting row is in it only when it found its pair.
 */
export function pairTransfers(rows: TransferCandidate[], accounts: OwnAccount[]): Map<number, TransferSide> {
  const out = new Map<number, TransferSide>();
  const owner = new Map(accounts.map((a) => [a.id, a.owner]));
  const book = new Map(accounts.map((a) => [a.id, a.book ?? '']));
  const rank = (from: number, to: number) => (owner.get(from) === owner.get(to) ? 0 : 1);
  const better = (from: number, a: number, b: number) => rank(from, a) - rank(from, b) || a - b;
  const target = new Map<number, number>();
  for (const r of rows) {
    if (r.waitsFor !== undefined) {
      target.set(r.id, r.waitsFor);
      continue;
    }
    if (!r.counterAccount) continue;
    let other: number | undefined;
    for (const a of accounts) {
      if (a.number !== r.counterAccount || a.id === r.accountId || book.get(a.id) !== book.get(r.accountId))
        continue;
      if (other === undefined || better(r.accountId, a.id, other) < 0) other = a.id;
    }
    if (other !== undefined && !accounts.some((a) => a.id === r.accountId && a.number === r.counterAccount))
      target.set(r.id, other);
  }
  const fits = (o: TransferCandidate, i: TransferCandidate) =>
    i.accountId !== o.accountId &&
    opposite(i.amount, o.amount) &&
    days(i.date, o.date) <= 3 &&
    (target.get(o.id) ?? i.accountId) === i.accountId &&
    (target.get(i.id) ?? o.accountId) === o.accountId &&
    (o.waitsFor !== undefined || i.waitsFor !== undefined || book.get(o.accountId) === book.get(i.accountId));
  const inflows = rows.filter((r) => r.amount > 0);
  const outflows = rows
    .filter((r) => r.amount < 0)
    .sort((a, b) => a.date.localeCompare(b.date) || a.id - b.id);
  const used = new Set<number>();
  for (const o of outflows) {
    let match: TransferCandidate | undefined;
    for (const i of inflows) {
      if (used.has(i.id) || !fits(o, i)) continue;
      const diff = match ? days(i.date, o.date) - days(match.date, o.date) : -1;
      if (!match || diff < 0 || (diff === 0 && better(o.accountId, i.accountId, match.accountId) < 0))
        match = i;
    }
    if (match) {
      used.add(match.id);
      out.set(o.id, { account: match.accountId, partner: match.id });
      out.set(match.id, { account: o.accountId, partner: o.id });
    }
  }
  for (const r of rows) {
    const to = target.get(r.id);
    if (to !== undefined && r.waitsFor === undefined && !out.has(r.id))
      out.set(r.id, { account: to, partner: null });
  }
  return out;
}

/** `pairTransfers` with only the account on the other side of each row. */
export function findTransfers(rows: TransferCandidate[], accounts: OwnAccount[]): Map<number, number> {
  return new Map([...pairTransfers(rows, accounts)].map(([id, side]) => [id, side.account]));
}

/**
 * The row of account `to` that is the other side of `tx`, sent or received by hand: the opposite amount at most
 * 3 days away, the closest day first, then the older row. `rows` are those still free to pair.
 */
export function partnerOf(
  tx: { date: string; amount: number },
  to: number,
  rows: { id: number; accountId: number; date: string; amount: number }[],
): number | null {
  let best: (typeof rows)[number] | undefined;
  for (const r of rows) {
    if (r.accountId !== to || !opposite(r.amount, tx.amount) || days(r.date, tx.date) > 3) continue;
    const diff = best ? days(r.date, tx.date) - days(best.date, tx.date) : -1;
    if (!best || diff < 0 || (diff === 0 && r.id < best.id)) best = r;
  }
  return best?.id ?? null;
}

export interface SplitPart {
  categoryId: number;
  amount: number;
}

/** Why parts cannot split `amount`: at least two, each with its sign, summing to it to the grosz; null when they can. */
export function splitError(amount: number, parts: SplitPart[]): string | null {
  if (parts.length < 2) return tr('bank.splitTwoParts');
  if (parts.some((p) => grosze(p.amount) === 0 || Math.sign(p.amount) !== Math.sign(amount)))
    return amount < 0 ? tr('bank.splitExpenseSign') : tr('bank.splitIncomeSign');
  const rest = grosze(amount) - parts.reduce((s, p) => s + grosze(p.amount), 0);
  if (rest === 0) return null;
  const left = ownAmount((Math.abs(rest) / 100).toFixed(2).replace('.', ','));
  return Math.sign(rest) === Math.sign(amount)
    ? tr('bank.splitTooSmall', { left })
    : tr('bank.splitTooLarge', { left });
}

/** Tags as written, trimmed, without repeats that differ only in letter case. */
export function cleanTags(tags: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const raw of tags) {
    const tag = raw.trim().replace(/\s+/g, ' ');
    const key = tag.toLowerCase();
    if (!tag || seen.has(key)) continue;
    seen.add(key);
    out.push(tag);
  }
  return out;
}

export interface Categorized {
  description: string;
  counterparty: string;
  categoryId: number;
  date: string;
}

/**
 * Gives a category to transactions nobody categorized: the one used most often for transactions with the same
 * telling words (then the same first word); between equal counts, the one used last. Null without history.
 */
export function categoryProposer(history: Categorized[]) {
  type Votes = Map<number, { n: number; last: string }>;
  const byKey = new Map<string, Votes>();
  const byFirst = new Map<string, Votes>();
  const vote = (all: Map<string, Votes>, key: string, h: Categorized) => {
    let votes = all.get(key);
    if (!votes) all.set(key, (votes = new Map()));
    const v = votes.get(h.categoryId) ?? { n: 0, last: '' };
    votes.set(h.categoryId, { n: v.n + 1, last: h.date > v.last ? h.date : v.last });
  };
  for (const h of history) {
    const key = suggestPattern(h.description, h.counterparty);
    vote(byKey, key, h);
    vote(byFirst, key.split(' ')[0]!, h);
  }
  return (tx: { description: string; counterparty: string }): number | null => {
    const key = suggestPattern(tx.description, tx.counterparty);
    const first = key.split(' ')[0]!;
    const votes = byKey.get(key) ?? (first ? byFirst.get(first) : undefined);
    let best: [number, { n: number; last: string }] | null = null;
    for (const e of votes ?? []) {
      if (!best || e[1].n > best[1].n || (e[1].n === best[1].n && e[1].last > best[1].last)) best = e;
    }
    return best && best[0];
  };
}

/** The day a purchase made on `date` shows again when hidden for `days` (null: until shown by hand). */
export function revealDay(date: string, days: number | null): string | null {
  if (days === null) return null;
  const d = new Date(`${date}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/**
 * "Wydatki osobiste" of a month: one line for every other person of the household, also at zero,
 * so whether anything is hidden shows only in the sum and never by a line appearing.
 */
export function personalLines(
  people: { id: number; name: string }[],
  sums: { userId: number; amount: number }[],
): { userId: number; name: string; amount: number }[] {
  return people.map((p) => {
    const cents = sums
      .filter((s) => s.userId === p.id)
      .reduce((a, s) => a + Math.round(Number(s.amount) * 100), 0);
    return { userId: p.id, name: p.name, amount: cents / 100 };
  });
}
