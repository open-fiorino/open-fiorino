import { normalizeText, suggestPattern } from './engine.js';

export interface Paid {
  description: string;
  counterparty: string;
  counterAccount?: string;
}

/** Words of a transfer that do not say who got the money. */
const ANYBODY = new Set(
  `przelew przelewy platnosc karta karty zakup blik transakcja operacja zlecenie stale telefon phone number transfer to ref
   wlasny srodkow przekaz wewnetrzny zewnetrzny przychodzacy wychodzacy krajowy natychmiastowy ekspresowy zwrot na do z w od
   dla i za pln eur usd konto rachunek wyplata wplata tytul tytulem nr`.split(/\s+/),
);
const TRANSFER = /(^| )(przelew|przelewy|przekaz|transfer|zlecenie)( |$)/;

/**
 * What makes two payments the same shop: its telling words. Money sent to a person or an office is the same only when
 * it goes to the same account, or to exactly the same name. Null when nothing tells.
 */
export function shopKey(tx: Paid): string | null {
  if (tx.counterAccount) return `account ${tx.counterAccount}`;
  const who = normalizeText(tx.counterparty);
  const all = `${normalizeText(tx.description)} ${who}`;
  const words = TRANSFER.test(all)
    ? who || normalizeText(tx.description)
    : suggestPattern(tx.description, tx.counterparty);
  const telling = words.split(' ').some((w) => w.length > 1 && !/\d/.test(w) && !ANYBODY.has(w));
  return telling ? words : null;
}

/** The category of the last choice for each shop; when choices differ, the last two must agree. Newest first. */
export function habits(choices: { key: string; categoryId: number }[]): Map<string, number> {
  const last = new Map<string, number[]>();
  for (const { key, categoryId } of choices) {
    const two = last.get(key);
    if (!two) last.set(key, [categoryId]);
    else if (two.length < 2) two.push(categoryId);
  }
  return new Map(
    [...last].filter(([, [a, b]]) => b === undefined || a === b).map(([key, [a]]) => [key, a!] as const),
  );
}
