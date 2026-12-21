export interface Phrase<T> {
  words: string;
  value: T;
}

/**
 * Finds the longest of many phrases in a normalized text, by whole words; between equal lengths the later one. Looks
 * only at phrases that begin with a word of the text, so a long list costs next to nothing.
 */
export function phraseFinder<T>(phrases: Phrase<T>[]) {
  const byFirst = new Map<string, (Phrase<T> & { order: number })[]>();
  phrases.forEach((p, order) => {
    if (!p.words) return;
    const first = p.words.split(' ', 1)[0]!;
    const same = byFirst.get(first);
    if (same) same.push({ ...p, order });
    else byFirst.set(first, [{ ...p, order }]);
  });
  const better = (a: Phrase<T> & { order: number }, b: Phrase<T> & { order: number }) =>
    a.words.length - b.words.length || a.order - b.order;

  return (text: string, fits: (value: T) => boolean = () => true): T | null => {
    const padded = ` ${text} `;
    let best: (Phrase<T> & { order: number }) | undefined;
    for (const word of new Set(text.split(' ')))
      for (const p of byFirst.get(word) ?? [])
        if ((!best || better(p, best) > 0) && padded.includes(` ${p.words} `) && fits(p.value)) best = p;
    return best ? best.value : null;
  };
}
