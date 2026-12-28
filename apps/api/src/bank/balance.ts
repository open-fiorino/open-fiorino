import { addDays } from '../common/dates.js';
import type { Queryable } from '../db/db.service.js';

export interface BalanceEvent {
  amount: number;
  date: string;
  source: 'file' | 'manual';
}

export type Balance = BalanceEvent;

/**
 * The balance an account would have if only `events` had happened, oldest first:
 * a balance typed by hand always replaces the current one, a statement only when it is not older.
 */
export function replayBalance(events: BalanceEvent[]): Balance | null {
  let current: Balance | null = null;
  for (const e of events) {
    if (e.source === 'manual' || !current || e.date >= current.date) current = e;
  }
  return current;
}

/** Puts back the account balance when the undone statement `importId` was the one that set it. */
export async function restoreBalance(q: Queryable, accountId: number, importId: number): Promise<void> {
  const [hit] = await q.query(
    `SELECT 1 FROM bank_accounts a JOIN imports i ON i.id = $2
     WHERE a.id = $1 AND a.balance_source = 'file'
       AND a.balance = i.closing_balance AND a.balance_date = i.closing_date`,
    [accountId, importId],
  );
  if (!hit) return;
  const events = await q.query<BalanceEvent>(
    `SELECT amount, date, source FROM (
       SELECT closing_balance AS amount, closing_date AS date, 'file' AS source, created_at AS at, id
       FROM imports WHERE bank_account_id = $1 AND id <> $2 AND closing_date IS NOT NULL
       UNION ALL
       SELECT manual_balance, manual_date, 'manual', manual_at, 0
       FROM bank_accounts WHERE id = $1 AND manual_at IS NOT NULL
     ) e ORDER BY at, id`,
    [accountId, importId],
  );
  const next = replayBalance(events);
  await q.query(
    'UPDATE bank_accounts SET balance = $2, balance_date = $3, balance_source = $4 WHERE id = $1',
    [accountId, next?.amount ?? null, next?.date ?? null, next?.source ?? null],
  );
}

/** A transaction as far as the balance goes. */
export interface Move {
  id: number;
  date: string;
  amount: number;
}

/** A balance at the end of day `date`. */
export interface Known {
  amount: number;
  date: string;
}

const cents = (x: number) => Math.round(x * 100);

/**
 * The balance at the end of `day`: the known balance with the moves after it up to `day` added, or the moves after
 * `day` up to it taken away. Null without a known balance.
 */
export function balanceOn(known: Known | null, moves: Move[], day: string): number | null {
  if (!known) return null;
  let total = cents(known.amount);
  for (const m of moves) {
    if (m.date > known.date && m.date <= day) total += cents(m.amount);
    else if (m.date > day && m.date <= known.date) total -= cents(m.amount);
  }
  return total / 100;
}

const order = (a: Move, b: Move) => (a.date < b.date ? -1 : a.date > b.date ? 1 : a.id - b.id);

/** The balance right after each move, by its id; moves of one day follow their ids. */
export function balancesAfter(known: Known | null, moves: Move[]): Map<number, number> {
  const after = new Map<number, number>();
  // Before every move: an empty day is earlier than all of them.
  const start = balanceOn(known, moves, '');
  if (start === null) return after;
  let total = cents(start);
  for (const m of [...moves].sort(order)) {
    total += cents(m.amount);
    after.set(m.id, total / 100);
  }
  return after;
}

/** The balance at the end of every day from `from` to `to`. */
export function dailyBalances(known: Known | null, moves: Move[], from: string, to: string): number[] {
  const start = balanceOn(known, moves, addDays(from, -1));
  if (start === null || from > to) return [];
  const byDay = new Map<string, number>();
  for (const m of moves) byDay.set(m.date, (byDay.get(m.date) ?? 0) + cents(m.amount));
  const values: number[] = [];
  let total = cents(start);
  for (let d = from; d <= to; d = addDays(d, 1)) {
    total += byDay.get(d) ?? 0;
    values.push(total / 100);
  }
  return values;
}

/** A day with the sum of its moves. */
export interface DayTotal {
  date: string;
  amount: number;
}

/** The sum of every day with moves, oldest first: enough to count a balance of any day from another. */
export function dayTotals(moves: Move[]): DayTotal[] {
  const byDay = new Map<string, number>();
  for (const m of [...moves].sort(order)) byDay.set(m.date, (byDay.get(m.date) ?? 0) + cents(m.amount));
  return [...byDay].map(([date, total]) => ({ date, amount: total / 100 }));
}
