import { type Cell, fold, type Sheets, textOf } from '../kit/index.js';

/** Header names after `fold`. */
const COLUMNS = {
  date: ['data', 'data operacji', 'data transakcji', 'data ksiegowania', 'data rozliczenia', 'data i czas'],
  kind: ['-', 'k/s', 'operacja', 'rodzaj', 'rodzaj operacji', 'typ operacji', 'tytul operacji', 'tytul'],
  security: ['papier', 'walor', 'nazwa papieru', 'nazwa waloru', 'papier wartosciowy'],
  isin: ['isin', 'kod isin'],
  quantity: ['ilosc', 'liczba', 'ilosc papierow', 'liczba papierow', 'liczba sztuk'],
  price: ['cena', 'kurs', 'cena jednostkowa', 'kurs transakcji'],
  value: ['wartosc', 'kwota', 'wartosc transakcji', 'wartosc brutto', 'kwota operacji'],
  fee: ['prowizja', 'oplata', 'prowizja maklerska'],
  net: ['po prowizji', 'wartosc po prowizji', 'kwota po prowizji', 'wartosc netto'],
  currency: ['waluta'],
  comment: ['opis', 'szczegoly', 'komentarz', 'uwagi'],
  order: ['nr zlecenia', 'numer zlecenia', 'nr transakcji', 'numer transakcji', 'nr operacji'],
} as const;
export type Column = keyof typeof COLUMNS;

export interface BossaTable {
  /** Index of the header row. */
  header: number;
  col: Partial<Record<Column, number>>;
  /**
   * `trades`: the securities history, one row per trade with the commission in its own column. `words`: the
   * financial history as exported today, the security in words. `columns`: a financial history with a column
   * for the security.
   */
  layout: 'trades' | 'words' | 'columns';
}

/** The sheet with the history: the only one of a CSV, or the first with any cell in a workbook. */
export const rowsOf = (sheets: Sheets): Cell[][] =>
  Object.values(sheets).find((rows) => rows.some((r) => r.some((c) => textOf(c) !== ''))) ?? [];

/**
 * The header row, found by names. A security column, or the exact four columns of the financial
 * history, tells a brokerage history from a bank statement, which has a date, a title and an amount too.
 */
export function findTable(rows: Cell[][]): BossaTable | null {
  for (let h = 0; h < Math.min(rows.length, 40); h++) {
    const col: Partial<Record<Column, number>> = {};
    rows[h].forEach((c, i) => {
      const name = fold(c);
      for (const [key, aliases] of Object.entries(COLUMNS) as [Column, readonly string[]][]) {
        if (col[key] === undefined && aliases.includes(name)) col[key] = i;
      }
    });
    const money = col.value !== undefined || col.net !== undefined;
    if (col.date !== undefined && col.kind !== undefined && col.security !== undefined && money) {
      const trades = col.fee !== undefined && col.quantity !== undefined;
      return { header: h, col, layout: trades ? 'trades' : 'columns' };
    }
    const names = rows[h].map(fold).filter(Boolean).join(';');
    if (names === 'data;tytul operacji;szczegoly;kwota') return { header: h, col, layout: 'words' };
  }
  return null;
}

/** Rows between the header and the end that hold neither an operation nor a sum. */
export const isSummary = (first: Cell | undefined) => /^(razem|suma|saldo)/i.test(fold(first));

/** The account number from the lines above the table; a date of the period is not one. */
export function accountOf(lines: Cell[][], isDate: (s: string) => boolean): string | null {
  for (const r of lines) {
    for (const c of r) {
      for (const [m] of textOf(c).matchAll(/\d{2}-\d{2}-\d{4,8}/g)) {
        if (m.length > 10 || !isDate(m)) return m;
      }
    }
  }
  return null;
}
