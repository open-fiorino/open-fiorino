import { parseBankCsv, parseMapped } from './banks.js';
import { type ColumnMapping, type Statement, StatementFormatError } from './common.js';
import { detectSep, type Sep, splitCsv } from './csv.js';
import { parseIntegrated } from './integration.js';
import { isMt940, parseMt940 } from './mt940.js';
import { tr } from '../../i18n/texts.js';

export {
  type BankId,
  type ColumnMapping,
  normalizeAccount,
  parseAmount,
  type Statement,
  StatementFormatError,
  type StatementRow,
} from './common.js';

export function decodeText(buf: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(buf);
  } catch {
    text = new TextDecoder('windows-1250').decode(buf);
  }
  return text.replace(/^\ufeff/, '');
}

export function previewGrid(buf: Uint8Array, rows = 12): string[][] {
  const text = decodeText(buf);
  return splitCsv(text, detectSep(text)).slice(0, rows);
}

export function parseStatement(buf: Uint8Array, mapping?: ColumnMapping): Statement {
  const text = decodeText(buf);
  if (!text.trim()) throw new StatementFormatError(tr('bank.noOperations'));
  if (mapping) return parseMapped(splitCsv(text, detectSep(text)), mapping);
  if (isMt940(text)) return parseMt940(text);
  const cache = new Map<Sep, string[][]>();
  const grids = (sep: Sep) => {
    const grid = cache.get(sep) ?? splitCsv(text, sep);
    cache.set(sep, grid);
    return grid;
  };
  const found = parseIntegrated(buf) ?? parseBankCsv(grids);
  if (!found) throw new StatementFormatError(tr('bank.layoutUnknown'), true);
  return found;
}
