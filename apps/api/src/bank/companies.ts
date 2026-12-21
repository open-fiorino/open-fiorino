import list from './companies.json' with { type: 'json' };
import { type CategoryKey, type EarlierKey, normalizeText } from './engine.js';
import { phraseFinder } from './phrases.js';

/** What a company sells or pays. The list names kinds only, so categories may change without touching it. */
export type Kind = Exclude<keyof typeof list, 'none'>;

interface KindOf {
  /** The starting envelope it belongs to. */
  category: CategoryKey;
  /** The category it had before, in a home that has not joined its categories into envelopes yet. */
  before?: EarlierKey;
  /** `income` never fits money going out, `spending` money coming in. */
  only?: 'income' | 'spending';
}

export const KINDS: Record<Kind, KindOf> = {
  groceries: { category: 'food' },
  restaurants: { category: 'eatingOut' },
  delivery: { category: 'eatingOut' },
  fuel: { category: 'transport' },
  cityTransport: { category: 'transport' },
  rail: { category: 'transport' },
  taxi: { category: 'transport' },
  parking: { category: 'transport' },
  pharmacy: { category: 'health' },
  drugstore: { category: 'health' },
  doctor: { category: 'health' },
  energy: { category: 'fixed', before: 'home' },
  gas: { category: 'fixed', before: 'home' },
  water: { category: 'fixed', before: 'home' },
  phone: { category: 'fixed', before: 'home' },
  insurance: { category: 'fixed', before: 'home' },
  housing: { category: 'fixed', before: 'home', only: 'spending' },
  furniture: { category: 'shopping', before: 'home' },
  building: { category: 'shopping', before: 'home' },
  electronics: { category: 'shopping', before: 'other' },
  clothes: { category: 'shopping', before: 'clothes' },
  children: { category: 'children' },
  pets: { category: 'children', before: 'other' },
  cinema: { category: 'fun' },
  sport: { category: 'fun' },
  books: { category: 'fun' },
  games: { category: 'fun' },
  streaming: { category: 'fixed', before: 'subscriptions' },
  software: { category: 'fixed', before: 'subscriptions' },
  travel: { category: 'fun' },
  onlineShops: { category: 'shopping', before: 'other' },
  flowers: { category: 'shopping', before: 'gifts' },
  salary: { category: 'income', only: 'income' },
  benefits: { category: 'income', only: 'income' },
};

/** The category of a kind in a home, from its categories by key. */
export const categoryOf = (kind: Kind, byKey: Map<string, number>): number | undefined =>
  byKey.get(KINDS[kind].category) ?? byKey.get(KINDS[kind].before ?? '');

/** Whether money of this sign may be of the kind: salary never goes out. */
export function fits(kind: Kind, amount: number): boolean {
  const { only } = KINDS[kind];
  return only === undefined || (only === 'income') === amount > 0;
}

export interface Company {
  name: string;
  kind: Kind;
  spellings: string[];
}

/** `Lidl`, `Biedronka|jmp`, or `Play: p4|doladowanie play` when the name alone is an everyday word. */
export function readEntry(entry: string): { name: string; spellings: string[] } {
  const [name, rest] = entry.split(': ') as [string, string?];
  const names = rest === undefined ? entry.split('|') : rest.split('|');
  return { name: name.split('|')[0]!, spellings: names.map(normalizeText) };
}

const { none, ...kinds } = list;
export const COMPANIES: Company[] = Object.entries(kinds).flatMap(([kind, entries]) =>
  entries.map((e) => ({ ...readEntry(e), kind: kind as Kind })),
);

const find = phraseFinder(COMPANIES.flatMap((c) => c.spellings.map((words) => ({ words, value: c }))));
/** Words that only look like a company, such as the "BP" of the bank PKO BP. */
const misleading = phraseFinder(none.map(normalizeText).map((words) => ({ words, value: words })));

/** The company a bank wrote about, told by whole words; the longest spelling wins. `text` is normalized. */
export function findCompany(text: string, amount: number): Company | null {
  let rest = text;
  for (let m = misleading(rest); m; m = misleading(rest)) rest = ` ${rest} `.replace(` ${m} `, ' | ').trim();
  return find(rest, ({ kind }) => fits(kind, amount));
}
