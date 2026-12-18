export type Sep = ';' | ',' | '\t';
export const SEPARATORS: Sep[] = [';', ',', '\t'];

export function splitCsv(text: string, sep: Sep): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (quoted) {
      if (ch !== '"') cell += ch;
      else if (text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = false;
    } else if (ch === '"' && cell.trim() === '') {
      quoted = true;
      cell = '';
    } else if (ch === sep) {
      row.push(cell);
      cell = '';
    } else if (ch === '\n') {
      row.push(cell.replace(/\r$/, ''));
      rows.push(row);
      row = [];
      cell = '';
    } else cell += ch;
  }
  if (cell || row.length) rows.push([...row, cell.replace(/\r$/, '')]);
  return rows.map((r) => {
    let end = r.length;
    while (end > 1 && r[end - 1].trim() === '') end--;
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
