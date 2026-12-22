import { INTEGRATIONS } from '@openfiorino/integrations';
import { fits, type Kind, KINDS } from './companies.js';
import { normalizeText } from './engine.js';
import { bankName } from './parsers/integration.js';

/** Bank by name -> its category, normalized -> the nearest kind of ours. */
export const BANK_CATEGORIES: Record<string, Record<string, string>> = Object.fromEntries(
  INTEGRATIONS.filter((i) => i.categories).map((i) => [
    bankName(i.texts.pl.name),
    Object.fromEntries(Object.entries(i.categories!).map(([name, kind]) => [normalizeText(name), kind])),
  ]),
);

/** What the category written by a bank means; null for a name nobody knows and one that says nothing. */
export function kindOfBank(bank: string, category: string, amount: number): Kind | null {
  const kind = BANK_CATEGORIES[bank]?.[normalizeText(category)];
  return kind && kind in KINDS && fits(kind as Kind, amount) ? (kind as Kind) : null;
}
