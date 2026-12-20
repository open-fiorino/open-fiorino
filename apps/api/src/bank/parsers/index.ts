import { type ColumnMapping, type Statement, StatementFormatError } from './common.js';
import { detectSep, splitCsv } from './csv.js';
import { parseIntegrated } from './integration.js';
import { parseMapped } from './mapped.js';
import { isMt940, parseMt940 } from './mt940.js';
import { tr } from '../../i18n/texts.js';

export {
  type ColumnMapping,
  normalizeAccount,
  sameAccount,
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

/** Every statement of a file: one, or one for each account it holds. */
export function parseStatements(buf: Uint8Array, mapping?: ColumnMapping): Statement[] {
  const text = decodeText(buf);
  if (!text.trim()) throw new StatementFormatError(tr('bank.noOperations'));
  if (mapping) return [parseMapped(splitCsv(text, detectSep(text)), mapping)];
  if (isMt940(text)) return [parseMt940(text)];
  const found = parseIntegrated(buf);
  if (!found) throw new StatementFormatError(tr('bank.layoutUnknown'), true);
  return found;
}

/** The only statement of a file, or the first of several. */
export const parseStatement = (buf: Uint8Array, mapping?: ColumnMapping): Statement =>
  parseStatements(buf, mapping)[0]!;
