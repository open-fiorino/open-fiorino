import { createHash } from 'node:crypto';
import { BANK_CATEGORIES, kindOfBank } from './bank-categories.js';
import { categoryOf, findCompany, isOffice, type Kind, type KindChoices, KINDS } from './companies.js';
import { type Paid, shopKey } from './habits.js';
import list from './companies.json' with { type: 'json' };
import { type Rule, ruleFinder, searchable } from './engine.js';

/** Changes with the list of companies or its categories, so older transactions are looked at again. */
export const LIST_VERSION = createHash('sha1')
  .update(JSON.stringify([list, KINDS, BANK_CATEGORIES]))
  .digest('hex')
  .slice(0, 12);

export interface Tx extends Paid {
  amount: number;
  /** Name of the bank and the category it wrote. */
  bank?: string;
  bankCategory?: string;
}
export interface Chosen {
  categoryId: number;
  by: 'rule' | 'learned' | 'company' | 'bank';
}

/** What was bought: an office by its account, a company by its words, and what the bank says at the very end. */
export function kindOfTx(tx: Tx): { kind: Kind; by: 'company' | 'bank' } | null {
  if (isOffice(tx.counterAccount ?? '', tx.amount)) return { kind: 'taxes', by: 'company' };
  const company = findCompany(searchable(tx.description, tx.counterparty), tx.amount)?.kind;
  if (company) return { kind: company, by: 'company' };
  const kind = kindOfBank(tx.bank ?? '', tx.bankCategory ?? '', tx.amount);
  return kind && { kind, by: 'bank' };
}

/**
 * The category of a transaction nobody gave one by hand: a rule of the home, what was chosen for the shop before,
 * the shared list of companies, and what the bank says at the very end, as banks are often wrong. `starting`: the home's
 * categories by their stable key; `learned`: by `shopKey`; `choices`: kinds of companies the home sends elsewhere.
 */
export function categorizer(
  rules: Rule[],
  starting: Map<string, number>,
  learned: Map<string, number> = new Map(),
  choices: KindChoices = new Map(),
) {
  const byRule = ruleFinder(rules);
  return (tx: Tx): Chosen | null => {
    const rule = byRule(searchable(tx.description, tx.counterparty));
    if (rule !== null) return { categoryId: rule, by: 'rule' };
    const habit = learned.size ? learned.get(shopKey(tx) ?? '') : undefined;
    if (habit !== undefined) return { categoryId: habit, by: 'learned' };
    const found = kindOfTx(tx);
    const categoryId = found && categoryOf(found.kind, starting, choices);
    return categoryId ? { categoryId, by: found.by } : null;
  };
}

export interface Present {
  categoryId: number | null;
  categoryBy: string | null;
}

/**
 * What a change of the home's rules makes of a transaction: a rule always counts, but a category once learned or taken
 * from the list of companies stays, so an update of the list never moves spending of past months.
 */
export const afterRules = (now: Present, chosen: Chosen | null): Present =>
  chosen?.by !== 'rule' && now.categoryId !== null && now.categoryBy !== 'rule'
    ? now
    : { categoryId: chosen?.categoryId ?? null, categoryBy: chosen?.by ?? null };

/** What a new list of companies makes of it: only an empty category is filled, and a rule that is gone is not named. */
export const afterUpdate = (now: Present, chosen: Chosen | null): Present => {
  if (now.categoryId === null)
    return { categoryId: chosen?.categoryId ?? null, categoryBy: chosen?.by ?? null };
  return chosen?.by === 'rule' || now.categoryBy !== 'rule' ? now : { ...now, categoryBy: 'company' };
};
