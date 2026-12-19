import { round2 } from '../../common/money.js';
import {
  type BankId,
  clean,
  type ColumnMapping,
  type Draft,
  finish,
  fold,
  normalizeAccount,
  parseAmount,
  parseDate,
  type Statement,
} from './common.js';
import type { Sep } from './csv.js';

/** `516931******1234`: the bank's cover over a card number. */
const MASKED_CARD = /^\s*['"]?\d{4,8}[*xX.]{3,}\d{2,4}\s*$/;

type Get = (name: string, offset?: number) => string;

interface Context {
  grid: string[][];
  header: number;
  get: (row: string[]) => Get;
}

interface Layout {
  bank: BankId;
  bankName: string;
  sep: Sep;
  /** The first one is the date column; rows without a digit there are footers or blanks. */
  columns: string[];
  row: (
    get: Get,
    cells: string[],
    map: Map<string, number>,
  ) => Omit<Draft, 'date' | 'amount'> & { date: string; amount: string | number | null };
  decimal?: ',' | '.';
  meta: (ctx: Context) => { account?: string | null; currency?: string };
}

const amountOrEmpty = (raw: string | number | null, decimal?: ',' | '.') =>
  raw === null || typeof raw === 'number' ? raw : clean(raw) ? parseAmount(raw, decimal) : ('empty' as const);
const balance = (raw: string, decimal?: ',' | '.') => (clean(raw) ? parseAmount(raw, decimal) : null);
const account = (raw: string) => normalizeAccount(raw) || null;
const afterLabel = (grid: string[][], header: number, label: string) => {
  const i = grid.slice(0, header).findIndex((r) => fold(r[0]) === label);
  return i < 0 ? '' : clean(grid[i + 1][0]);
};

const PKO_LABELS: Record<string, 'title' | 'name' | 'account' | 'place'> = {
  tytul: 'title',
  'nazwa odbiorcy': 'name',
  'nazwa nadawcy': 'name',
  'rachunek odbiorcy': 'account',
  'rachunek nadawcy': 'account',
  lokalizacja: 'place',
};

const LAYOUTS: Layout[] = [
  {
    bank: 'mbank',
    bankName: 'mBank',
    sep: ';',
    columns: ['data operacji', 'data ksiegowania', 'opis operacji', 'tytul', 'nadawca/odbiorca', 'kwota'],
    row: (get) => ({
      date: get('data operacji'),
      amount: get('kwota'),
      description: get('tytul') || get('opis operacji'),
      counterparty: get('nadawca/odbiorca'),
      counterAccount: normalizeAccount(get('numer konta')),
      balance: balance(get('saldo po operacji')),
    }),
    meta: ({ grid, header }) => ({
      account: account(afterLabel(grid, header, 'numer rachunku')),
      currency: afterLabel(grid, header, 'waluta'),
    }),
  },
  {
    bank: 'pko',
    bankName: 'PKO BP',
    sep: ',',
    columns: ['data operacji', 'typ transakcji', 'kwota', 'waluta', 'opis transakcji'],
    row: (get, cells, map) => {
      const found: Record<string, string> = {};
      const rest: string[] = [];
      for (const cell of cells.slice(map.get('opis transakcji')).map(clean).filter(Boolean)) {
        const m = /^([^:]{3,30}):\s*(.*)$/.exec(cell);
        const key = m && PKO_LABELS[fold(m[1])];
        if (key && !found[key]) found[key] = m[2];
        else rest.push(cell);
      }
      const place = /Adres:\s*(.*?)\s*(Miasto:|Kraj:|$)/.exec(found.place ?? '')?.[1] ?? '';
      return {
        date: get('data operacji'),
        amount: get('kwota'),
        description: found.title || clean([get('typ transakcji'), ...rest].join(' ')),
        counterparty: found.name || place,
        counterAccount: normalizeAccount(found.account ?? ''),
        balance: balance(get('saldo po transakcji')),
      };
    },
    meta: ({ grid, header, get }) => ({ currency: get(grid[header + 1] ?? [])('waluta') }),
  },
  {
    bank: 'ing',
    bankName: 'ING',
    sep: ';',
    columns: [
      'data transakcji',
      'dane kontrahenta',
      'tytul',
      'nr rachunku',
      'kwota transakcji (waluta rachunku)',
    ],
    row: (get) => ({
      date: get('data transakcji'),
      amount: get('kwota transakcji (waluta rachunku)'),
      description: get('tytul') || get('szczegoly'),
      counterparty: get('dane kontrahenta'),
      counterAccount: normalizeAccount(get('nr rachunku')),
      balance: balance(get('saldo po transakcji')),
    }),
    meta: ({ grid, header, get }) => {
      const first = grid
        .slice(header + 1)
        .map(get)
        .find((g) => parseDate(g('data transakcji')));
      return {
        account: first ? account(first('konto')) : null,
        currency: first?.('kwota transakcji (waluta rachunku)', 1),
      };
    },
  },
  {
    bank: 'pekao',
    bankName: 'Pekao',
    sep: ';',
    columns: [
      'data ksiegowania',
      'nadawca/odbiorca',
      'rachunek zrodlowy',
      'rachunek docelowy',
      'tytulem',
      'kwota operacji',
    ],
    row: (get) => {
      const out = (parseAmount(get('kwota operacji')) ?? 0) < 0;
      return {
        date: get('data ksiegowania'),
        amount: get('kwota operacji'),
        // The title of a card payment is only the masked number of the card.
        description: (MASKED_CARD.test(get('tytulem')) ? '' : get('tytulem')) || get('typ operacji'),
        counterparty: get('nadawca/odbiorca'),
        counterAccount: normalizeAccount(get(out ? 'rachunek docelowy' : 'rachunek zrodlowy')),
        balance: null,
      };
    },
    meta: ({ grid, header, get }) => {
      for (const g of grid.slice(header + 1).map(get)) {
        const amount = parseAmount(g('kwota operacji'));
        if (amount === null) continue;
        return {
          account: account(g(amount < 0 ? 'rachunek zrodlowy' : 'rachunek docelowy')),
          currency: g('waluta'),
        };
      }
      return {};
    },
  },
  {
    bank: 'millennium',
    bankName: 'Millennium',
    sep: ',',
    decimal: '.',
    columns: ['data transakcji', 'numer rachunku/karty', 'obciazenia', 'uznania', 'saldo'],
    row: (get) => {
      const debit = get('obciazenia');
      const credit = get('uznania');
      const d = parseAmount(debit, '.');
      const c = parseAmount(credit, '.');
      return {
        date: get('data transakcji'),
        amount:
          !debit && !credit
            ? ''
            : (debit && d === null) || (credit && c === null)
              ? null
              : round2((c ?? 0) - Math.abs(d ?? 0)),
        description: get('opis') || get('rodzaj transakcji'),
        counterparty: get('odbiorca/zleceniodawca'),
        counterAccount: normalizeAccount(get('na konto/z konta')),
        balance: balance(get('saldo'), '.'),
      };
    },
    meta: ({ grid, header, get }) => ({
      account: account(get(grid[header + 1] ?? [])('numer rachunku/karty')),
      currency: get(grid[header + 1] ?? [])('waluta'),
    }),
  },
];

const looksLikeRow = (dateCell: string) => /^\s*\d/.test(dateCell);

function headerMap(row: string[]): Map<string, number> {
  const map = new Map<string, number>();
  row.forEach((c, i) => {
    const k = fold(c);
    if (k && !map.has(k)) map.set(k, i);
  });
  return map;
}

const getter =
  (map: Map<string, number>) =>
  (row: string[]): Get =>
  (name, offset = 0) => {
    const i = map.get(name);
    return i === undefined ? '' : clean(row[i + offset]);
  };

type Head = Pick<Statement, 'bank' | 'bankName' | 'format' | 'account' | 'currency'>;
const currencyOf = (raw: string | undefined) => (/^[A-Z]{3}$/.test(clean(raw)) ? clean(raw) : 'PLN');

export function parseBankCsv(grids: (sep: Sep) => string[][]): Statement | null {
  for (const layout of LAYOUTS) {
    const grid = grids(layout.sep);
    const header = grid
      .slice(0, 40)
      .findIndex((r) => layout.columns.every((c) => r.some((cell) => fold(cell) === c)));
    if (header < 0) continue;
    const map = headerMap(grid[header]);
    const get = getter(map);
    const dateCol = grid[header].findIndex((cell) => fold(cell) === layout.columns[0]);
    const drafts: Draft[] = grid
      .slice(header + 1)
      .filter((r) => looksLikeRow(r[dateCol] ?? ''))
      .map((r) => {
        const d = layout.row(get(r), r, map);
        return { ...d, date: parseDate(d.date), amount: amountOrEmpty(d.amount, layout.decimal) };
      });
    const meta = layout.meta({ grid, header, get });
    const head: Head = {
      bank: layout.bank,
      bankName: layout.bankName,
      format: 'csv',
      account: meta.account ?? null,
      currency: currencyOf(meta.currency),
    };
    return finish(head, drafts);
  }
  return parseSantander(grids(','));
}

function parseSantander(grid: string[][]): Statement | null {
  const [info, ...data] = grid;
  if (!info || normalizeAccount(info[1] ?? '').length !== 26) return null;
  const rows = data.filter((r) => looksLikeRow(r[0]));
  if (!rows.length || !/^\d{2}-\d{2}-\d{4}$/.test(clean(rows[0][0]))) return null;
  const drafts: Draft[] = rows.map((r) => ({
    date: parseDate(r[0], 'DMY') ?? parseDate(r[1] ?? '', 'DMY'),
    amount: amountOrEmpty(r[5] ?? '', ','),
    description: clean(r[2]),
    counterparty: clean(r[4]),
    counterAccount: normalizeAccount(r[3] ?? ''),
    balance: balance(r[6] ?? '', ','),
  }));
  return finish(
    {
      bank: 'santander',
      bankName: 'Santander',
      format: 'csv',
      account: account(info[1]),
      currency: currencyOf(info[3]),
    },
    drafts,
  );
}

export function parseMapped(grid: string[][], m: ColumnMapping): Statement {
  const cell = (r: string[], i?: number) => (i === undefined ? '' : clean(r[i]));
  const drafts: Draft[] = grid
    .slice(m.headerRows)
    .filter((r) => cell(r, m.date) || cell(r, m.amount))
    .map((r) => ({
      date: parseDate(cell(r, m.date), m.dateFormat),
      amount: amountOrEmpty(cell(r, m.amount), m.decimal),
      description: cell(r, m.description),
      counterparty: cell(r, m.counterparty),
      counterAccount: '',
      balance: m.balance === undefined ? null : balance(cell(r, m.balance), m.decimal),
    }));
  return finish(
    { bank: 'custom', bankName: 'Inny bank', format: 'csv', account: null, currency: 'PLN' },
    drafts,
  );
}
