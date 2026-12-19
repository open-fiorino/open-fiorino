import {
  type Cell,
  fold,
  type Integration,
  type Operation,
  type Parsed,
  parseNumber,
  parseTime,
  type ReadFile,
  rowRefs,
  textOf,
} from '../kit/index.js';
import texts from './pl.json' with { type: 'json' };

const HEADER = 'data ksiegowania;typ operacji;wartosc;kapital do splaty';
const CURRENCY = /\s*([A-Z]{3})$/;

const rowsOf = ({ sheets }: ReadFile): Cell[][] => Object.values(sheets)[0] ?? [];
const headerOf = (rows: Cell[][]) =>
  rows.slice(0, 20).findIndex((r) => r.map(fold).filter(Boolean).join(';') === HEADER);

/** The history of a loan, the newest first: money given out, fees added to the principal and installments. */
function parse(file: ReadFile): Parsed {
  const rows = rowsOf(file);
  const header = headerOf(rows);
  const ref = rowRefs();
  const operations: Operation[] = [];
  const balances: Parsed['balances'] = [];
  const unrecognized: Parsed['unrecognized'] = [];
  rows.slice(header < 0 ? rows.length : header + 1).forEach((r, i) => {
    if (r.every((c) => !textOf(c))) return;
    const source = String(header + 2 + i);
    const [when, label, value, left] = [r[0], textOf(r[1]), textOf(r[2]), r[3]];
    const date = parseTime(when)?.slice(0, 10);
    const currency = CURRENCY.exec(value)?.[1] ?? 'PLN';
    const amount = parseNumber(value.replace(CURRENCY, ''));
    const owed = parseNumber(left);
    const t = fold(label);
    const type = t.startsWith('wyplata')
      ? 'payout'
      : /prowizj|ubezpiecz/.test(t)
        ? 'fee'
        : t.startsWith('splata')
          ? 'installment'
          : null;
    if (!date || !Number.isFinite(amount) || !Number.isFinite(owed) || !type) {
      unrecognized.push({ source, text: [textOf(when), label, value].filter(Boolean).join(' ') });
      return;
    }
    const money = Math.abs(amount);
    operations.push({
      type,
      date,
      // A fee the bank added to the principal never reached the borrower: nothing came, all of it is the fee.
      changes: [{ currency, amount: type === 'payout' ? money : type === 'installment' ? -money : 0 }],
      ...(type === 'fee' ? { fee: money } : {}),
      ref: ref(date, label, amount, owed),
      source,
      label,
    });
    balances.push({ date, currency, amount: owed });
  });
  return { account: { number: null, currency: 'PLN' }, assets: {}, operations, balances, unrecognized };
}

/** The history of a loan as a Polish bank exports it. The file does not say which bank it is. */
export const loanHistory: Integration = {
  id: 'loan-history',
  target: 'loan',
  broker: '',
  kinds: [
    {
      id: 'history',
      accept: ['.csv'],
      verified: true,
      detect: (file) => (headerOf(rowsOf(file)) >= 0 ? 1 : 0),
      parse,
    },
  ],
  texts,
};
