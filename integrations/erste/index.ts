import {
  type Cell,
  currencyOf,
  type Integration,
  nothing,
  type Parsed,
  parseNumber,
  parseTime,
  plain,
  type ReadFile,
  type Row,
  rowsOf,
  statement,
} from '../kit/index.js';
import en from './en.json' with { type: 'json' };
import pl from './pl.json' with { type: 'json' };

const POLISH_DAY = /^\d{2}-\d{2}-\d{4}$/;

/** There is no header: the first line sums the account up, with the day of the export and the number. */
function summaryOf(rows: Cell[][]): { number: string; currency: string | null } | null {
  const [day, from, number, , currency] = (rows[0] ?? []).map(plain);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day ?? '') || !POLISH_DAY.test(from ?? '')) return null;
  if (number.replace(/\D/g, '').length !== 26) return null;
  return { number, currency: currencyOf(currency ?? '') };
}

/** Days, description, the other side, its account, amount, balance and the number of the row. */
function parse(file: ReadFile): Parsed {
  const rows = rowsOf(file);
  const summary = summaryOf(rows);
  if (!summary) return nothing();
  const out = statement();
  rows.slice(1).forEach((cells, i) => {
    const [booked = '', day = '', description = '', party, other, amount = '', balance] = cells.map(plain);
    if (!POLISH_DAY.test(booked) || !amount) return;
    const raw = () => undefined;
    const row: Row = { source: String(i + 2), cells, raw, get: () => '', at: () => -1 };
    out.add(row, {
      date: parseTime(booked) ? booked : day,
      amount: parseNumber(amount),
      currency: summary.currency,
      description,
      label: '',
      party,
      other,
      balance: parseNumber(balance),
    });
  });
  return out.done(summary);
}

/** Erste Bank Polska, until April 2026 Santander: the history of an account. */
export const erste: Integration = {
  id: 'erste',
  broker: '',
  kinds: [
    {
      id: 'account',
      target: 'bank',
      accept: ['.csv'],
      checked: { by: 'others', month: '2026-11' },
      detect: (file) => (summaryOf(rowsOf(file)) ? 1 : 0),
      parse,
    },
  ],
  texts: { pl, en },
};
