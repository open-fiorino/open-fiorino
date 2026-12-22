import {
  type Cell,
  currencyOf,
  findTable,
  fold,
  type Integration,
  nothing,
  type Parsed,
  parseNumber,
  plain,
  type ReadFile,
  statement,
} from '../kit/index.js';
import en from './en.json' with { type: 'json' };
import pl from './pl.json' with { type: 'json' };

const AMOUNT = 'kwota transakcji (waluta rachunku)';
const NEEDED = ['data transakcji', 'dane kontrahenta', 'tytul', 'nr rachunku', AMOUNT];

const isNumber = (s: string) => s.replace(/\D/g, '').length === 26;

/** Names and numbers of the accounts listed above the table, under `Wybrane rachunki:`. */
function listed(before: Cell[][]): Map<string, string> {
  const out = new Map<string, string>();
  const from = before.findIndex((r) => fold(r[0]) === 'wybrane rachunki');
  for (const r of from < 0 ? [] : before.slice(from + 1)) {
    const [name, ...rest] = r.map(plain);
    if (!name) break;
    out.set(name, rest.find(isNumber) ?? '');
  }
  return out;
}

/** Operations of one or several accounts; with several the column `Konto` names the one of each. */
function parse(file: ReadFile): Parsed {
  const table = findTable(file, NEEDED);
  if (!table) return nothing();
  const out = statement();
  const known = listed(table.before);
  const accounts: NonNullable<Parsed['accounts']> = {};
  const [only] = known;
  let currency: string | null = null;
  for (const row of table.rows) {
    const { get } = row;
    if (!/^\d/.test(get('data transakcji'))) continue;
    if (!get(AMOUNT)) {
      out.skip('pending');
      continue;
    }
    const of = currencyOf(get(AMOUNT, 1));
    currency ??= of;
    const named = get('konto');
    const on = named || (known.size === 1 ? only![0] : '');
    accounts[on] ??= {
      name: isNumber(on) ? '' : on,
      number: isNumber(on) ? on : known.get(on) || null,
      currency: of,
    };
    out.add(row, {
      date: get('data transakcji'),
      amount: parseNumber(get(AMOUNT)),
      currency: of,
      description: get('tytul') || get('szczegoly'),
      label: get('szczegoly'),
      party: get('dane kontrahenta'),
      other: get('nr rachunku'),
      balance: parseNumber(get('saldo po transakcji')),
      number: get('nr transakcji'),
      on,
    });
  }
  return out.done({ number: null, currency }, accounts);
}

/** ING: the list of transactions. */
export const ing: Integration = {
  id: 'ing',
  broker: '',
  kinds: [
    {
      id: 'account',
      target: 'bank',
      accept: ['.csv'],
      checked: { by: 'others', month: '2026-12' },
      detect: (file) => (findTable(file, NEEDED) ? 1 : 0),
      parse,
    },
  ],
  texts: { pl, en },
};
