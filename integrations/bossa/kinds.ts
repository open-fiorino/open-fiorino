import { classify, fold, type OperationType } from '../kit/index.js';

/** Kind of a Bossa operation; fees and taxes first, because their titles name the trade too. */
export function kindOf(title: string, amount: number): OperationType {
  const t = fold(title);
  if (/podat/.test(t)) return 'tax';
  if (/prowizj|oplat/.test(t)) return 'fee';
  // "Wypłata dywidendy" and "Wypłata odsetek" come in, so they go before the withdrawal.
  if (/dywid/.test(t)) return 'dividend';
  if (/odset|kupon/.test(t)) return 'interest';
  if (/wyplat|przelew wych/.test(t)) return 'withdrawal';
  if (/wplat|przelew przych/.test(t)) return 'deposit';
  if (/kupn|zakup|^k$/.test(t)) return 'buy';
  if (/sprzeda|^s$/.test(t)) return 'sell';
  return classify(title, amount);
}
