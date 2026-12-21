import list from './companies.json' with { type: 'json' };
import { type CategoryKey, normalizeText } from './engine.js';
import { phraseFinder } from './phrases.js';

/** What a company sells or pays. The list names kinds only, so categories may change without touching it. */
export type Kind = Exclude<keyof typeof list, 'none'>;

/** The nearest starting category of every kind; `income` never fits money going out, `spending` money coming in. */
export const KINDS: Record<Kind, { category: CategoryKey; only?: 'income' | 'spending' }> = {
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
  energy: { category: 'home' },
  gas: { category: 'home' },
  water: { category: 'home' },
  phone: { category: 'home' },
  insurance: { category: 'home' },
  housing: { category: 'home', only: 'spending' },
  furniture: { category: 'home' },
  building: { category: 'home' },
  electronics: { category: 'other' },
  clothes: { category: 'clothes' },
  children: { category: 'children' },
  pets: { category: 'other' },
  cinema: { category: 'fun' },
  sport: { category: 'fun' },
  books: { category: 'fun' },
  games: { category: 'fun' },
  streaming: { category: 'subscriptions' },
  software: { category: 'subscriptions' },
  travel: { category: 'fun' },
  onlineShops: { category: 'other' },
  flowers: { category: 'gifts' },
  salary: { category: 'income', only: 'income' },
  benefits: { category: 'income', only: 'income' },
};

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
