import {
  currencyOf,
  findTable,
  type Integration,
  nothing,
  type Parsed,
  parseNumber,
  type ReadFile,
  statement,
} from '../kit/index.js';
import en from './en.json' with { type: 'json' };
import pl from './pl.json' with { type: 'json' };

const NEEDED = [
  'data transakcji',
  'nazwa nadawcy',
  'nazwa odbiorcy',
  'szczegoly transakcji',
  'kwota w walucie rachunku',
];

/** The history of an account. Rows of a credit account may stand among them, with a number of their own. */
function parse(file: ReadFile): Parsed {
  const table = findTable(file, NEEDED);
  if (!table) return nothing();
  const out = statement();
  const accounts: NonNullable<Parsed['accounts']> = {};
  const rows = table.rows.flatMap((row) => {
    const { get } = row;
    if (!/^\d/.test(get('data transakcji')) || !get('kwota w walucie rachunku')) return [];
    const amount = parseNumber(get('kwota w walucie rachunku'));
    const [mine, other] = amount < 0 ? ['nadawcy', 'odbiorcy'] : ['odbiorcy', 'nadawcy'];
    return [{ row, amount, other, own: get(`numer rachunku ${mine}`) }];
  });
  // A card payment has no number at all; with one account in the file it is surely that one.
  const numbers = new Set(rows.map((r) => r.own).filter(Boolean));
  const only = numbers.size === 1 ? [...numbers][0] : '';
  for (const { row, amount, other, own } of rows) {
    const { get } = row;
    const on = own || only;
    const currency = currencyOf(get('waluta rachunku'));
    accounts[on] ??= { name: '', number: on || null, currency };
    out.add(row, {
      date: get('data transakcji'),
      amount,
      currency,
      description: get('szczegoly transakcji'),
      label: '',
      party: get(`nazwa ${other}`),
      other: get(`numer rachunku ${other}`),
      on,
    });
  }
  return out.done({ number: null, currency: null }, accounts);
}

/** Alior Bank: the history of operations. */
export const alior: Integration = {
  id: 'alior',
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
