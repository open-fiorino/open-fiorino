import { tr } from '../../core/i18n';
import type { IconName } from '../../ui';

/** Icons of categories with the beginnings of words they are known by; people name categories as they like. */
const KNOWN: [IconName, string][] = [
  ['food', tr('transactions.wordsFood')],
  ['shopping', tr('transactions.wordsShopping')],
  ['transport', tr('transactions.wordsTransport')],
  ['energy', tr('transactions.wordsEnergy')],
  ['home', tr('transactions.wordsHome')],
  ['health', tr('transactions.wordsHealth')],
  ['fun', tr('transactions.wordsFun')],
  ['clothes', tr('transactions.wordsClothes')],
  ['children', tr('transactions.wordsChildren')],
  ['gift', tr('transactions.wordsGift')],
  ['earnings', tr('transactions.wordsEarnings')],
  ['travel', tr('transactions.wordsTravel')],
  ['education', tr('transactions.wordsEducation')],
  ['pets', tr('transactions.wordsPets')],
  ['phone', tr('transactions.wordsPhone')],
  ['insurance', tr('transactions.wordsInsurance')],
  ['sport', tr('transactions.wordsSport')],
];
const WORDS = KNOWN.map(([icon, words]) => [icon, words.split(', ')] as const);

/** The icon of a category by its name, or the one for anything else. */
export function categoryIcon(name: string): IconName {
  const parts = name.toLocaleLowerCase('pl').split(/[^\p{L}]+/u);
  return WORDS.find(([, words]) => words.some((w) => parts.some((p) => p.startsWith(w))))?.[0] ?? 'other';
}
