import {
  currencyOf,
  findTable,
  fold,
  type Integration,
  nothing,
  type Parsed,
  parseNumber,
  type ReadFile,
  round2,
  statement,
} from '../kit/index.js';
import en from './en.json' with { type: 'json' };
import pl from './pl.json' with { type: 'json' };

/** Columns by the language of the app; `State` stays English in a Polish file. */
const POLISH = {
  type: 'rodzaj',
  product: 'produkt',
  started: 'data rozpoczecia',
  done: 'data zrealizowania',
  description: 'opis',
  amount: 'kwota',
  fee: 'oplata',
  currency: 'waluta',
  state: 'state',
  balance: 'saldo',
};
const ENGLISH: typeof POLISH = {
  type: 'type',
  product: 'product',
  started: 'started date',
  done: 'completed date',
  description: 'description',
  amount: 'amount',
  fee: 'fee',
  currency: 'currency',
  state: 'state',
  balance: 'balance',
};

function tableOf(file: ReadFile) {
  for (const columns of [POLISH, ENGLISH]) {
    const table = findTable(file, Object.values(columns));
    if (table) return { table, columns };
  }
  return null;
}

/** Operations of a currency account. Its number is not in the file; a pocket or savings are a product apart. */
function parse(file: ReadFile): Parsed {
  const found = tableOf(file);
  if (!found) return nothing();
  const { table, columns: c } = found;
  const out = statement();
  const accounts: NonNullable<Parsed['accounts']> = {};
  for (const row of table.rows) {
    const { get } = row;
    if (!/^\d/.test(get(c.started))) continue;
    const state = fold(get(c.state));
    if (state !== 'completed' && state !== 'zakonczono') {
      out.skip(/pending|toku|oczek/.test(state) ? 'pending' : 'rejected');
      continue;
    }
    const currency = currencyOf(get(c.currency));
    const on = [get(c.product), currency].filter(Boolean).join(' ');
    accounts[on] ??= { name: on, number: null, currency };
    // The fee stands apart but leaves the account with the operation.
    const fee = parseNumber(get(c.fee)) || 0;
    out.add(row, {
      date: get(c.done),
      amount: round2(parseNumber(get(c.amount)) - fee),
      currency,
      description: get(c.description),
      label: get(c.type),
      balance: parseNumber(get(c.balance)),
      on,
    });
  }
  return out.done({ number: null, currency: null }, accounts);
}

/** Revolut: the statement of an account in one currency. */
export const revolut: Integration = {
  id: 'revolut',
  broker: '',
  kinds: [
    {
      id: 'account',
      target: 'bank',
      accept: ['.csv'],
      checked: { by: 'others', month: '2026-11' },
      detect: (file) => (tableOf(file) ? 1 : 0),
      parse,
    },
  ],
  texts: { pl, en },
};
