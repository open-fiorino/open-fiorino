import { round2 } from '../../common/money.js';
import { plural } from '../../i18n/texts.js';
import { tr } from '../../i18n/texts.js';

export interface StatementRow {
  /** `YYYY-MM-DD`, operation date (booking date when the file has no other). */
  date: string;
  /** Signed, in the account currency: negative leaves the account. */
  amount: number;
  description: string;
  counterparty: string;
  counterAccount: string;
  balance: number | null;
  /** The category the bank gave it, in its own words. */
  bankCategory?: string;
  /** The description earlier versions of the app saved for this row, when it differs. */
  formerly?: string;
  /** Number of the row at the bank, and the day it booked it when that is another one: only from the bank itself. */
  ref?: string | null;
  booked?: string | null;
}

export interface Statement {
  /** Id of the integration, or `mt940` and `custom`. */
  bank: string;
  bankName: string;
  format: 'csv' | 'mt940' | 'bank';
  /** All its digits, or only the ones the file shows: `1114*0001`. */
  account: string | null;
  /** Name of the account in a file without its number; empty when the file has none. */
  label: string;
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
  const digits = raw.replace(/^[\s'"/]*PL/i, '').replace(/\D/g, '');
  return digits.length < 10 ? '' : digits;
}

/** The number of an account in a statement: whole, or with the covered middle left out as `1114*0001`. */
export function accountKey(raw: string): string | null {
  const whole = normalizeAccount(raw);
  if (whole && !/[xX*]/.test(raw)) return whole;
  const covered = /(\d{4,8})\s*[.*xX]{2,}\s*(\d{4})\s*$/.exec(raw);
  return covered ? `${covered[1]}*${covered[2]}` : null;
}

/** Whether two numbers may be the same account; a covered one fits every number with its ends. */
export function sameAccount(a: string, b: string): boolean {
  if (a === b) return true;
  const [covered, other] = a.includes('*') ? [a, b] : [b, a];
  if (!covered.includes('*') || other.includes('*')) return false;
  const [start = '', end = ''] = covered.split('*');
  return other.startsWith(start) && other.endsWith(end);
}

export function parseAmount(raw: string, decimal?: ',' | '.'): number | null {
  let s = raw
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
  n === 1 ? tr('bank.skippedOne') : tr('bank.skippedRows', { count: plural(n, 'bank.rowCount') });

export function finish(
  head: Pick<Statement, 'bank' | 'bankName' | 'format' | 'account' | 'currency' | 'label'>,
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
  if (!rows.length) throw new StatementFormatError(tr('bank.noOperations'));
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
