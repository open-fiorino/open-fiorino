/** New reports one account may send within an hour. */
export const HOURLY_LIMIT = 10;

/**
 * Stems of the meaningful words of a title, for finding similar reports. Polish words change their
 * endings, so only the first five letters count ("kredytu" finds "kredyt").
 */
export function stems(title: string): string[] {
  const words = title
    .toLowerCase()
    .split(/[^\p{L}\p{N}]+/u)
    .filter((w) => w.length > 3)
    .map((w) => w.slice(0, 5));
  return [...new Set(words)].slice(0, 8);
}

/** `ILIKE` patterns for the stems, with the wildcards of the text itself escaped. */
export const likePatterns = (words: string[]) => words.map((w) => `%${w.replace(/[\\%_]/g, '\\$&')}%`);
