import type { Operation, Parsed, SkipReason } from './format.js';
import { parseTime, rowRefs, textOf } from './read.js';
import type { Row } from './table.js';

export interface Entry {
  /** As the file has it: a text, or the number of a day in a spreadsheet. */
  date: string | number;
  amount: number;
  currency: string | null;
  /** What it was for; the kind of the operation when the file has no title; null when the party alone names it. */
  description: string | null;
  /** The description earlier versions of the reader gave the row, when it differs. */
  formerly?: string;
  /** Kind of the operation in the words of the file. */
  label: string;
  party?: string;
  /** Number of the account on the other side. */
  other?: string;
  balance?: number;
  /** Number the bank gave the operation. */
  number?: string;
  on?: string;
  /** Category the bank gave it. */
  category?: string;
}

/** Collects the rows of a bank statement into `Parsed`, the same way for every bank. */
export function statement() {
  const ref = rowRefs();
  const operations: Operation[] = [];
  const unrecognized: Parsed['unrecognized'] = [];
  const skipped: Partial<Record<SkipReason, number>> = {};
  return {
    add(row: Row, e: Entry) {
      const date = parseTime(e.date)?.slice(0, 10);
      if (!date || !Number.isFinite(e.amount)) {
        unrecognized.push({ source: row.source, text: row.cells.map(textOf).filter(Boolean).join(' ') });
        return;
      }
      operations.push({
        type: e.amount < 0 ? 'expense' : 'income',
        date,
        changes: [{ currency: e.currency ?? 'PLN', amount: e.amount }],
        party: { name: e.party ?? '', account: e.other || null },
        ref: ref(e.number || null, e.on ?? null, date, e.amount, e.party ?? '', e.description ?? ''),
        source: row.source,
        label: e.label,
        description: e.description === null ? '' : e.description || e.label,
        ...(e.balance !== undefined && Number.isFinite(e.balance) ? { balance: e.balance } : {}),
        ...(e.category ? { category: e.category } : {}),
        ...(e.formerly === undefined ? {} : { formerly: e.formerly }),
        ...(e.on === undefined ? {} : { on: e.on }),
      });
    },
    skip(why: SkipReason) {
      skipped[why] = (skipped[why] ?? 0) + 1;
    },
    done(account: Parsed['account'], accounts?: Parsed['accounts']): Parsed {
      return {
        account,
        ...(accounts ? { accounts } : {}),
        assets: {},
        operations,
        balances: [],
        unrecognized,
        ...(Object.keys(skipped).length ? { skipped } : {}),
      };
    },
  };
}

/** What a parser gives back for a file that is not its own. */
export const nothing = (): Parsed => statement().done({ number: null, currency: null });
