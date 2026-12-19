import { round2 } from '../../common/money.js';
import { plural } from '../../mail/engine.js';

export type BankId = 'mbank' | 'pko' | 'ing' | 'santander' | 'pekao' | 'millennium' | 'mt940' | 'custom';

export interface StatementRow {
  /** `YYYY-MM-DD`, operation date (booking date when the file has no other). */
  date: string;
  /** Signed, in the account currency: negative leaves the account. */
  amount: number;
  description: string;
  counterparty: string;
  counterAccount: string;
  balance: number | null;
}

export interface Statement {
  bank: BankId;
  bankName: string;
  format: 'csv' | 'mt940';
  account: string | null;
  currency: string;
  rows: StatementRow[];
  closingBalance: { amount: number; date: string } | null;
  warnings: string[];
}

export interface ColumnMapping {
  headerRows: number;
  date: number;
  amount: number;
  description: number;
  counterparty?: number;
  balance?: number;
  dateFormat: 'YMD' | 'DMY';
  decimal: ',' | '.';
}

export class StatementFormatError extends Error {
  constructor(
    message: string,
    readonly unknownLayout = false,
  ) {
    super(message);
  }
}

/** A row read from the file; `amount: 'empty'` marks rows to drop silently (card blockades). */
export interface Draft extends Omit<StatementRow, 'date' | 'amount'> {
  date: string | null;
  amount: number | null | 'empty';
}

export const clean = (s: string | undefined) => (s ?? '').replace(/\s+/g, ' ').trim();

export const fold = (s: string | undefined) => {
  const folded = clean(s)
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/ł/gi, 'l')
    .toLowerCase()
    .replace(/^[#'"\s]+/, '')
    .split('/')
    .map((part) => part.trim())
    .join('/');
  let end = folded.length;
  while (end > 0 && /["\s]/.test(folded[end - 1])) end--;
  return folded.slice(0, end);
};

export function normalizeAccount(raw: string): string {
  const digits = (raw ?? '').replace(/^[\s'"/]*PL/i, '').replace(/\D/g, '');
  return digits.length < 10 ? '' : digits;
}

export function parseAmount(raw: string, decimal?: ',' | '.'): number | null {
  let s = (raw ?? '')
    .replace(/[\u2212\u2013]/g, '-')
    .replace(/[\s\u00a0\u202f']/g, '')
    .replace(/^[A-Z]{3}|[A-Z]{3}$/i, '');
  if (!s) return null;
  const dec =
    decimal ??
    (s.includes(',') && s.includes('.')
      ? s.lastIndexOf(',') > s.lastIndexOf('.')
        ? ','
        : '.'
      : (s.match(/,/g)?.length ?? 0) === 1
        ? ','
        : '.');
  const thousands = dec === ',' ? '.' : ',';
  s = s.split(thousands).join('').replace(dec, '.');
  if (!/^[+-]?(\d+(\.\d*)?|\.\d+)$/.test(s)) return null;
  return round2(Number(s)) || 0;
}

export function parseDate(raw: string, format?: 'YMD' | 'DMY'): string | null {
  const s = clean(raw);
  const ymd = format !== 'DMY' ? /^(\d{4})[-./](\d{1,2})[-./](\d{1,2})/.exec(s) : null;
  const dmy = format !== 'YMD' ? /^(\d{1,2})[-./](\d{1,2})[-./](\d{4})/.exec(s) : null;
  const p = ymd ? [ymd[1], ymd[2], ymd[3]] : dmy ? [dmy[3], dmy[2], dmy[1]] : null;
  if (!p) return null;
  const out = `${p[0]}-${p[1].padStart(2, '0')}-${p[2].padStart(2, '0')}`;
  const d = new Date(`${out}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== out ? null : out;
}

const skipped = (n: number) =>
  n === 1
    ? 'Pominięto 1 wiersz, którego nie da się odczytać. Sprawdź go w pliku i dopisz ręcznie.'
    : `Pominięto ${plural(n, 'wiersz', 'wiersze', 'wierszy')}, których nie da się odczytać. Sprawdź je w pliku i dopisz ręcznie.`;

export function finish(
  head: Pick<Statement, 'bank' | 'bankName' | 'format' | 'account' | 'currency'>,
  drafts: Draft[],
  closing?: Statement['closingBalance'],
): Statement {
  let bad = 0;
  const rows: StatementRow[] = [];
  for (const d of drafts) {
    if (d.amount === 'empty') continue;
    if (d.date === null || d.amount === null) bad++;
    else rows.push({ ...d, date: d.date, amount: d.amount });
  }
  if (!rows.length) throw new StatementFormatError('W pliku nie ma żadnych operacji.');
  if (rows[0].date > rows[rows.length - 1].date) rows.reverse();
  rows.sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
  const withBalance = rows.filter((r) => r.balance !== null).at(-1);
  return {
    ...head,
    rows,
    closingBalance:
      closing ?? (withBalance ? { amount: withBalance.balance as number, date: withBalance.date } : null),
    warnings: bad ? [skipped(bad)] : [],
  };
}
