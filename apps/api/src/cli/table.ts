/** Text that a person typed, without marks that could move the cursor or colour a terminal. */
const safe = (text: string) => text.replace(/[\p{Cc}\p{Cf}]/gu, '?');

const lengthOf = (text: string) => Array.from(text).length;

/** Rows under their headings, in columns as wide as they need. */
export function table(headings: string[], rows: string[][]): string {
  const all = [headings, ...rows.map((r) => r.map(safe))];
  const widths = headings.map((_, i) => Math.max(...all.map((r) => lengthOf(r[i]!))));
  const pad = (text: string, width: number) => text + ' '.repeat(width - lengthOf(text));
  return all
    .map((r) =>
      r
        .map((cell, i) => pad(cell, widths[i]!))
        .join('  ')
        .trimEnd(),
    )
    .join('\n');
}
