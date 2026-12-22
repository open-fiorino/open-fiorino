import {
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

const NEEDED = ['data transakcji', 'numer rachunku/karty', 'obciazenia', 'uznania', 'saldo'];

/** Accounts and cards together, each row with the number of its own; the number of a card is covered. */
function parse(file: ReadFile): Parsed {
  const table = findTable(file, NEEDED);
  if (!table) return nothing();
  const out = statement();
  const accounts: NonNullable<Parsed['accounts']> = {};
  /** The same rows of one card may come once more under another number of it. */
  const cards = new Map<string, Map<string, number>>();
  for (const row of table.rows) {
    const { get, raw } = row;
    const [debit, credit] = [get('obciazenia'), get('uznania')];
    if (!/^\d/.test(get('data transakcji')) || (!debit && !credit)) continue;
    // Debits have their minus already; older files left it out.
    const amount = (credit ? parseNumber(credit) : 0) - (debit ? Math.abs(parseNumber(debit)) : 0);
    const on = get('numer rachunku/karty');
    const currency = currencyOf(get('waluta'));
    if (/[xX*]/.test(on)) {
      const same = [get('data transakcji'), get('data rozliczenia'), get('opis'), amount].join('|');
      const own = cards.get(on) ?? new Map<string, number>();
      cards.set(on, own);
      const n = (own.get(same) ?? 0) + 1;
      own.set(same, n);
      if ([...cards].some(([card, rows]) => card !== on && (rows.get(same) ?? 0) >= n)) {
        out.skip('repeated');
        continue;
      }
    }
    accounts[on] ??= { name: '', number: on || null, currency };
    out.add(row, {
      date: get('data transakcji'),
      amount,
      currency,
      description: get('opis'),
      label: get('rodzaj transakcji'),
      // The name and the address stand apart by a hard space.
      party: plain(textOf(raw('odbiorca/zleceniodawca')).split(' ')[0]),
      other: get('na konto/z konta'),
      balance: parseNumber(get('saldo')),
      on,
    });
  }
  return out.done({ number: null, currency: null }, accounts);
}

/** Bank Millennium: the history of transactions from Millenet. */
export const millennium: Integration = {
  id: 'millennium',
  broker: '',
  kinds: [
    {
      id: 'account',
      target: 'bank',
      accept: ['.csv'],
      checked: { by: 'others', month: '2026-10' },
      detect: (file) => (findTable(file, NEEDED) ? 1 : 0),
      parse,
    },
  ],
  texts: { pl, en },
};
