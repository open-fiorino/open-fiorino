import type { Cell, ReadFile } from './format.js';
import { fold, textOf } from './read.js';

/** `Nadawca / Odbiorca` and `#Nadawca/Odbiorca` are the same column. */
export const columnName = (c: Cell | undefined) => fold(c).replace(/\s*\/\s*/g, '/');

/** Without the apostrophes that keep numbers as text in a spreadsheet, and with single spaces. */
export const plain = (c: Cell | undefined) => textOf(c).replace(/^'|'$/g, '').replace(/\s+/g, ' ').trim();

export const rowsOf = ({ sheets }: ReadFile): Cell[][] => Object.values(sheets)[0] ?? [];

export interface Row {
  /** Number of the row in the file, from 1. */
  source: string;
  cells: Cell[];
  /** The cell of a column as it is; `next` counts columns to the right, for repeated names. */
  raw: (column: string, next?: number) => Cell | undefined;
  /** The same as tidy text. */
  get: (column: string, next?: number) => string;
  /** Place of a column, from 0; -1 without it. */
  at: (column: string) => number;
}

export interface Table {
  has: (column: string) => boolean;
  rows: Row[];
  /** What stands above the header. */
  before: Cell[][];
}

/** The table under the first row that names every column of `needed` (folded, see `columnName`); null without one. */
export function findTable(file: ReadFile, needed: string[]): Table | null {
  const all = rowsOf(file);
  const at = all.slice(0, 80).findIndex((r) => {
    const names = r.map(columnName);
    return needed.every((n) => names.includes(n));
  });
  if (at < 0) return null;
  const names = all[at].map(columnName);
  return {
    has: (column) => names.includes(column),
    before: all.slice(0, at),
    rows: all.slice(at + 1).map((cells, i) => {
      const raw = (column: string, next = 0) => {
        const k = names.indexOf(column);
        return k < 0 ? undefined : cells[k + next];
      };
      return {
        source: String(at + 2 + i),
        cells,
        raw,
        get: (column: string, next?: number) => plain(raw(column, next)),
        at: (column: string) => names.indexOf(column),
      };
    }),
  };
}

/** The first cell under a row that starts with `label`, in the lines above a table. */
export function under(rows: Cell[][], label: string): string {
  const i = rows.findIndex((r) => fold(r[0]) === label);
  return i < 0 ? '' : plain(rows[i + 1]?.[0]);
}

export const currencyOf = (text: string): string | null => (/^[A-Z]{3}$/.test(text) ? text : null);
