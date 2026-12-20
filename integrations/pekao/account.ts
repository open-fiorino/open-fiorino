import {
  type Cell,
  type FileKind,
  fold,
  type Operation,
  type Parsed,
  parseNumber,
  parseTime,
  type ReadFile,
  rowRefs,
  textOf,
} from '../kit/index.js';

/** `516931******1234`: the bank's cover over a card number, the whole title of a card payment. */
const MASKED_CARD = /^'?\d{4,8}[*xX.]{3,}\d{2,4}$/;

const NEEDED = [
  'data ksiegowania',
  'nadawca/odbiorca',
  'rachunek zrodlowy',
  'rachunek docelowy',
  'tytulem',
  'kwota operacji',
];

/** `Nadawca / Odbiorca` and `Nadawca/Odbiorca` are the same column. */
const nameOf = (c: Cell | undefined) => fold(c).replace(/\s*\/\s*/g, '/');
/** Numbers start with an apostrophe, so a spreadsheet leaves them as text. */
const plain = (c: Cell | undefined) => textOf(c).replace(/^'/, '').replace(/\s+/g, ' ').trim();

const rowsOf = ({ sheets }: ReadFile): Cell[][] => Object.values(sheets)[0] ?? [];
const headerOf = (rows: Cell[][]) =>
  rows.slice(0, 40).findIndex((r) => {
    const names = r.map(nameOf);
    return NEEDED.every((n) => names.includes(n));
  });

/** Operations of an account, the newest first. The file has no balance. */
function parse(file: ReadFile): Parsed {
  const rows = rowsOf(file);
  const header = headerOf(rows);
  const names = (rows[header] ?? []).map(nameOf);
  const ref = rowRefs();
  const operations: Operation[] = [];
  const unrecognized: Parsed['unrecognized'] = [];
  let own: string | null = null;
  let currency: string | null = null;
  rows.slice(header < 0 ? rows.length : header + 1).forEach((r, i) => {
    const get = (name: string) => plain(r[names.indexOf(name)]);
    // Below the operations a file may have a summary; an operation starts with its day.
    if (!/^\d/.test(get('data ksiegowania')) || !get('kwota operacji')) return;
    const source = String(header + 2 + i);
    const date = parseTime(get('data ksiegowania'))?.slice(0, 10);
    const amount = parseNumber(get('kwota operacji'));
    const [title, label, party] = [get('tytulem'), get('typ operacji'), get('nadawca/odbiorca')];
    if (!date || !Number.isFinite(amount)) {
      unrecognized.push({ source, text: r.map(textOf).filter(Boolean).join(' ') });
      return;
    }
    const [mine, other] = amount < 0 ? ['zrodlowy', 'docelowy'] : ['docelowy', 'zrodlowy'];
    own ??= get(`rachunek ${mine}`) || null;
    const of = /^[A-Z]{3}$/.test(get('waluta')) ? get('waluta') : 'PLN';
    currency ??= of;
    const number = get('numer referencyjny');
    operations.push({
      type: amount < 0 ? 'expense' : 'income',
      date,
      changes: [{ currency: of, amount }],
      party: { name: party, account: get(`rachunek ${other}`) || null },
      ref: ref(number || null, date, amount, party, title),
      source,
      label,
      description: (MASKED_CARD.test(title) ? '' : title) || label,
    });
  });
  return { account: { number: own, currency }, assets: {}, operations, balances: [], unrecognized };
}

export const account: FileKind = {
  id: 'account',
  target: 'bank',
  accept: ['.csv'],
  checked: '2026-12',
  detect: (file) => (headerOf(rowsOf(file)) >= 0 ? 1 : 0),
  parse,
};
