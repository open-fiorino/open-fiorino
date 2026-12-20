import {
  currencyOf,
  type FileKind,
  findTable,
  nothing,
  type Parsed,
  parseNumber,
  type ReadFile,
  statement,
  under,
} from '../kit/index.js';

const NEEDED = ['data operacji', 'data ksiegowania', 'opis operacji', 'tytul', 'nadawca/odbiorca', 'kwota'];
/** At the end of the title of a card payment; the day of the operation says the same. */
const CARD_DAY = /\s*DATA TRANSAKCJI:\s*\d{4}-\d{2}-\d{2}/;

function parse(file: ReadFile): Parsed {
  const table = findTable(file, NEEDED);
  if (!table) return nothing();
  const out = statement();
  const currency = currencyOf(under(table.before, 'waluta'));
  for (const row of table.rows) {
    const { get } = row;
    if (!/^\d/.test(get('data operacji'))) continue;
    if (!get('kwota')) {
      out.skip('pending');
      continue;
    }
    out.add(row, {
      date: get('data operacji'),
      amount: parseNumber(get('kwota').replace(/ [A-Z]{3}$/, '')),
      currency,
      description: get('tytul').replace(CARD_DAY, ''),
      label: get('opis operacji'),
      party: get('nadawca/odbiorca'),
      other: get('numer konta'),
      balance: parseNumber(get('saldo po operacji')),
    });
  }
  return out.done({ number: under(table.before, 'numer rachunku') || null, currency });
}

export const summary: FileKind = {
  id: 'summary',
  target: 'bank',
  accept: ['.csv'],
  checked: { by: 'others', month: '2026-09' },
  detect: (file) => (findTable(file, NEEDED) ? 1 : 0),
  parse,
};
