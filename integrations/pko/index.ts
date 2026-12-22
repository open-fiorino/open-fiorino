import {
  currencyOf,
  findTable,
  fold,
  type Integration,
  nothing,
  type Parsed,
  parseNumber,
  plain,
  type ReadFile,
  type Row,
  statement,
} from '../kit/index.js';
import en from './en.json' with { type: 'json' };
import pl from './pl.json' with { type: 'json' };

const NEEDED = ['data operacji', 'typ transakcji', 'kwota', 'waluta', 'opis transakcji'];

/** `Label: value` in the columns from the description on, most of them without a name. */
function details(row: Row, from: number): Record<string, string> {
  const out: Record<string, string> = {};
  for (const cell of row.cells.slice(from).map(plain)) {
    const m = /^([^:]{3,30}):\s*(.*)$/.exec(cell);
    if (m) out[fold(m[1])] ??= m[2];
  }
  return out;
}

/** The history of an account. Whose account it is the file does not say. */
function parse(file: ReadFile): Parsed {
  const table = findTable(file, NEEDED);
  if (!table) return nothing();
  const out = statement();
  let currency: string | null = null;
  for (const row of table.rows) {
    const { get } = row;
    const label = get('typ transakcji');
    if (fold(label) === 'blokada') {
      out.skip('pending');
      continue;
    }
    if (!/^\d/.test(get('data operacji')) || !get('kwota')) continue;
    const d = details(row, row.at('opis transakcji'));
    // A card payment has only numbers for a title; the place says where it was.
    const title = /^[\d\s]*$/.test(d['tytul'] ?? '') ? '' : d['tytul'];
    const place = /Adres:\s*(.*?)\s*(?:Miasto:|Kraj:|$)/.exec(d['lokalizacja'] ?? '')?.[1] ?? '';
    currency ??= currencyOf(get('waluta'));
    out.add(row, {
      date: get('data operacji'),
      amount: parseNumber(get('kwota')),
      currency: currencyOf(get('waluta')),
      description: title,
      label,
      party: d['nazwa odbiorcy'] ?? d['nazwa nadawcy'] ?? place,
      other: d['rachunek odbiorcy'] ?? d['rachunek nadawcy'],
      balance: parseNumber(get('saldo po transakcji')),
    });
  }
  return out.done({ number: null, currency });
}

/** PKO BP: the history of an account from iPKO. */
export const pko: Integration = {
  id: 'pko',
  broker: '',
  kinds: [
    {
      id: 'account',
      target: 'bank',
      accept: ['.csv'],
      checked: { by: 'others', month: '2026-11' },
      detect: (file) => (findTable(file, NEEDED) ? 1 : 0),
      parse,
    },
  ],
  texts: { pl, en },
};
