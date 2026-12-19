/** Spreadsheet-friendly CSV for Polish Excel: semicolons, decimal commas, BOM, CRLF. */

export const plNum = (x: number) => String(Math.round(x * 1e6) / 1e6).replace('.', ',');
export const plMoney = (x: number) => x.toFixed(2).replace('.', ',');

export const cell = (v: string | number) => {
  // A spreadsheet would run text that starts like a formula.
  const s = typeof v === 'string' && /^[=+@\t\r-]/.test(v) && !/^-[\d,]+$/.test(v) ? `'${v}` : String(v);
  return /[;"\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function csv(lines: (string | number)[][]): string {
  return '﻿' + lines.map((l) => l.map(cell).join(';')).join('\r\n') + '\r\n';
}
