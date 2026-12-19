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
