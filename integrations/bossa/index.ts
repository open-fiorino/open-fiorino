import type { FileKind, Integration, Parsed, ReadFile } from '../kit/index.js';
import { textOf } from '../kit/index.js';
import { readColumns } from './columns.js';
import en from './en.json' with { type: 'json' };
import pl from './pl.json' with { type: 'json' };
import { type BossaTable, findTable, rowsOf } from './table.js';
import { readWords } from './words.js';

const DEAL = /rozliczenie transakcji|dm bo[sś]|dywidend|obligacji/i;

/** Names of the broker or of its exports, in the file name or above the table. */
const isNamed = (file: ReadFile, header: number) =>
  /bossa|dm bo[sś]|his(pw|fin)/i.test(
    `${file.name} ${rowsOf(file.sheets)
      .slice(0, header)
      .map((r) => r.join(' '))
      .join(' ')}`,
  );

const kind = (id: string, layouts: BossaTable['layout'][]): FileKind => ({
  id,
  accept: ['.csv'],
  target: 'broker',
  checked: { by: 'us', month: '2026-12' },
  detect(file) {
    const rows = rowsOf(file.sheets);
    const table = findTable(rows);
    if (!table || !layouts.includes(table.layout)) return 0;
    if (table.layout === 'words')
      return rows.slice(table.header).some((r) => DEAL.test(textOf(r[1]))) ? 0.95 : 0.7;
    return table.layout === 'trades' || isNamed(file, table.header) ? 0.9 : 0.7;
  },
  parse(file): Parsed {
    const rows = rowsOf(file.sheets);
    const table = findTable(rows);
    if (!table) {
      return {
        account: { number: null, currency: 'PLN' },
        assets: {},
        operations: [],
        balances: [],
        unrecognized: [],
      };
    }
    return table.layout === 'words' ? readWords(rows, table) : readColumns(rows, table);
  },
});

/** Bossa (DM BOŚ): two histories that complete each other. */
export const bossa: Integration = {
  id: 'bossa',
  broker: 'bossa',
  kinds: [kind('financial', ['words', 'columns']), kind('securities', ['trades'])],
  texts: { pl, en },
};
