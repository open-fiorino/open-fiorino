import { round2 } from '../../common/money.js';
import { type Cell, readCsv } from '../sheets.js';
import { BrokerFormatError, type BrokerFile, type ParsedOp, type RawFile } from './adapter.js';
import { classify, parseNumber, parseTime, rowIds, symbolOf } from './common.js';

/** Columns the person pointed at, 0-based; rows above `headerRows` are skipped. */
export interface BrokerMapping {
  headerRows: number;
  date: number;
  type: number;
  amount: number;
  symbol?: number;
  quantity?: number;
  price?: number;
  comment?: number;
}

const GRID_ROWS = 15;
const GRID_COLUMNS = 12;

const isBlank = (c: Cell | undefined) => c === null || c === undefined || String(c).trim() === '';
const text = (c: Cell | undefined) => (isBlank(c) ? '' : String(c).trim());

/**
 * Rows of the first non-empty sheet. A CSV is decoded again through `RawFile.text()`, because the
 * sheet reader takes every text file for UTF-8 and Polish brokers often write Windows-1250.
 */
export function fileRows(file: RawFile): Cell[][] {
  const sheets = file.sheets();
  const names = Object.keys(sheets);
  if (names.length === 1 && names[0] === 'csv') return readCsv(file.text());
  return Object.values(sheets).find((rows) => rows.some((r) => r.some((c) => !isBlank(c)))) ?? [];
}

/** The top of the file as text, for the person to point at the columns. */
export function brokerGrid(file: RawFile): string[][] {
  return fileRows(file)
    .slice(0, GRID_ROWS)
    .map((r) => r.slice(0, GRID_COLUMNS).map(text));
}

const optionalNumber = (c: Cell | undefined): number | null => {
  const n = parseNumber(c);
  return Number.isFinite(n) ? n : null;
};

/** Reads a file of an unknown layout with the columns the person pointed at. */
export function parseMapped(file: RawFile, m: BrokerMapping): BrokerFile {
  const at = (r: Cell[], i: number | undefined) => (i === undefined ? undefined : r[i]);
  const id = rowIds();
  const ops: ParsedOp[] = [];
  const unread: string[] = [];

  for (const r of fileRows(file).slice(m.headerRows)) {
    if (r.every(isBlank)) continue;
    const time = parseTime(at(r, m.date));
    const amount = parseNumber(at(r, m.amount));
    const rawType = text(at(r, m.type));
    if (!time || !Number.isFinite(amount)) {
      unread.push(r.map(text).filter(Boolean).join(' ').slice(0, 80));
      continue;
    }
    const label = text(at(r, m.symbol));
    const symbol = label ? symbolOf(label) : null;
    const quantity = optionalNumber(at(r, m.quantity));
    const price = optionalNumber(at(r, m.price));
    const comment = text(at(r, m.comment));
    const rounded = round2(amount);
    ops.push({
      externalId: id(time, rawType, symbol, quantity, rounded, comment),
      type: classify(rawType, amount),
      rawType,
      time,
      symbol,
      name: label || null,
      quantity,
      price,
      amount: rounded,
      comment,
    });
  }
  if (!ops.length) {
    throw new BrokerFormatError(
      'We wskazanych kolumnach nie ma żadnej operacji z datą i kwotą. Sprawdź, czy kolumny i liczba wierszy nagłówka się zgadzają.',
    );
  }
  const warnings = unread.length
    ? [`Pominąłem wiersze bez daty lub kwoty: ${unread.length} (np. „${unread[0]}”).`]
    : [];
  return { account: null, currency: 'PLN', currencyGuessed: true, wrapper: null, ops, warnings };
}
