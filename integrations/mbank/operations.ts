import {
  type FileKind,
  findTable,
  nothing,
  type Parsed,
  parseNumber,
  type ReadFile,
  statement,
  textOf,
} from '../kit/index.js';

const NEEDED = ['data operacji', 'opis operacji', 'rachunek', 'kategoria', 'kwota'];

/** `SHOP   KIND OF OPERATION   99114…`: parts of the description stand apart by three spaces. */
function describe(text: string): { description: string; other: string } {
  const parts = text
    .trim()
    .split(/\s{2,}/)
    .filter(Boolean);
  const other = /^\d{26}$/.test(parts.at(-1) ?? '') ? parts.pop()! : '';
  return { description: parts.join(' '), other };
}

/** Operations of every account at once; the number of an account is covered: `eKonto 9911 ... 0001`. */
function parse(file: ReadFile): Parsed {
  const table = findTable(file, NEEDED);
  if (!table) return nothing();
  const out = statement();
  const accounts: NonNullable<Parsed['accounts']> = {};
  for (const row of table.rows) {
    const { get, raw } = row;
    if (!/^\d/.test(get('data operacji'))) continue;
    if (!get('kwota')) {
      out.skip('pending');
      continue;
    }
    const [, money, currency = null] = /^(.*?)(?: ([A-Z]{3}))?$/.exec(get('kwota'))!;
    const on = get('rachunek');
    accounts[on] ??= { name: on.replace(/\s*\d{4}\s*\.\.\..*$/, ''), number: on || null, currency };
    const { description, other } = describe(textOf(raw('opis operacji')));
    out.add(row, {
      date: get('data operacji'),
      amount: parseNumber(money),
      currency,
      description,
      label: '',
      other,
      balance: parseNumber(get('saldo po operacji').replace(/ [A-Z]{3}$/, '')),
      on,
      category: get('kategoria'),
    });
  }
  return out.done({ number: null, currency: null }, accounts);
}

export const operations: FileKind = {
  id: 'operations',
  target: 'bank',
  accept: ['.csv'],
  checked: { by: 'others', month: '2026-11' },
  detect: (file) => (findTable(file, NEEDED) ? 1 : 0),
  parse,
};
