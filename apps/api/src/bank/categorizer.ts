import { createHash } from 'node:crypto';
import { BANK_CATEGORIES, kindOfBank } from './bank-categories.js';
import { categoryOf, findCompany, KINDS } from './companies.js';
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

/**
 * The category of a transaction nobody gave one by hand: a rule of the home, what was chosen for the shop before,
 * the shared list of companies, and what the bank says at the very end, as banks are often wrong. `starting`: the home's categories by their stable key; `learned`: by `shopKey`.
 */
export function categorizer(
  rules: Rule[],
  starting: Map<string, number>,
  learned: Map<string, number> = new Map(),
) {
  const byRule = ruleFinder(rules);
  return (tx: Tx): Chosen | null => {
    const text = searchable(tx.description, tx.counterparty);
    const rule = byRule(text);
    if (rule !== null) return { categoryId: rule, by: 'rule' };
    const habit = learned.size ? learned.get(shopKey(tx) ?? '') : undefined;
    if (habit !== undefined) return { categoryId: habit, by: 'learned' };
    const company = findCompany(text, tx.amount)?.kind;
    const kind = company ?? kindOfBank(tx.bank ?? '', tx.bankCategory ?? '', tx.amount);
    const categoryId = kind && categoryOf(kind, starting);
    return categoryId ? { categoryId, by: company ? 'company' : 'bank' } : null;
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
