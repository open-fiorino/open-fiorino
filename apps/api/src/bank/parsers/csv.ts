import { readCsv } from '../../imports/sheets.js';

export type Sep = ';' | ',' | '\t';
const SEPARATORS: Sep[] = [';', ',', '\t'];

/** Cells of a text file without the empty ones at the ends of rows. */
export function splitCsv(text: string, sep: Sep): string[][] {
  return readCsv(text, sep).map((r) => {
    let end = r.length;
    while (end > 1 && r[end - 1]!.trim() === '') end--;
    return r.slice(0, end);
  });
}

/** The separator that gives the widest typical row; preamble lines barely count. */
export function detectSep(text: string): Sep {
  const sample = text.split('\n').slice(0, 40).join('\n');
  const width = (sep: Sep) => {
    const counts = splitCsv(sample, sep)
      .filter((r) => r.some((c) => c.trim()))
      .map((r) => r.length)
      .sort((a, b) => a - b);
    return counts[Math.floor(counts.length / 2)] ?? 0;
  };
  return SEPARATORS.reduce((a, b) => (width(b) > width(a) ? b : a));
}
