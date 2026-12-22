import {
  type Cell,
  currencyOf,
  findTable,
  type Integration,
  nothing,
  type Parsed,
  parseNumber,
  plain,
  type ReadFile,
  statement,
  textOf,
} from '../kit/index.js';
import en from './en.json' with { type: 'json' };
import pl from './pl.json' with { type: 'json' };

const NEEDED = ['data transakcji', 'data zaksiegowania', 'data odrzucenia', 'kwota', 'opis', 'produkt'];

const linesOf = (c: Cell | undefined) => textOf(c).split(/\r?\n/).map(plain).filter(Boolean);

/** The list of operations as a spreadsheet; each row names its account in `Produkt`, the number in a second line. */
function parse(file: ReadFile): Parsed {
  const table = findTable(file, NEEDED);
  if (!table) return nothing();
  const out = statement();
  const accounts: NonNullable<Parsed['accounts']> = {};
  for (const row of table.rows) {
    const { get, raw } = row;
    if (!get('data transakcji') || !get('kwota')) continue;
    if (get('data odrzucenia')) {
      out.skip('rejected');
      continue;
    }
    if (!get('data zaksiegowania')) {
      out.skip('pending');
      continue;
    }
    const amount = parseNumber(raw('kwota'));
    const currency = currencyOf(get('waluta'));
    const on = get('produkt');
    const [name = '', number] = linesOf(raw('produkt'));
    accounts[on] ??= { name, number: number ?? null, currency };
    // Older files had one column for both sides.
    const both = table.has('nadawca/odbiorca');
    const [party = ''] = linesOf(raw(both ? 'nadawca/odbiorca' : amount < 0 ? 'odbiorca' : 'nadawca'));
    const day = raw('data transakcji');
    out.add(row, {
      date: day ?? '',
      amount,
      currency,
      description: get('opis'),
      label: get('typ transakcji'),
      party,
      balance: parseNumber(raw('saldo po transakcji')),
      on,
    });
  }
  return out.done({ number: null, currency: null }, accounts);
}

/** BNP Paribas: the list of operations from GOonline. */
export const bnp: Integration = {
  id: 'bnp',
  broker: '',
  kinds: [
    {
      id: 'account',
      target: 'bank',
      accept: ['.xlsx'],
      checked: { by: 'others', month: '2026-11' },
      detect: (file) => (findTable(file, NEEDED) ? 1 : 0),
      parse,
    },
  ],
  texts: { pl, en },
};
