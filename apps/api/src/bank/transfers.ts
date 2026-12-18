import type { Queryable } from '../db/db.service.js';
import { findTransfers } from './engine.js';

/**
 * Marks own transfers among rows nobody decided about yet. Returns how many were marked.
 * `recheck` first drops every automatic mark, so a pair whose partner is gone stops counting as a transfer.
 */
export async function detectTransfers(q: Queryable, userId: number, recheck = false): Promise<number> {
  if (recheck) {
    await q.query(
      `UPDATE bank_tx SET transfer = false, transfer_by = NULL WHERE user_id = $1 AND transfer_by = 'auto'`,
      [userId],
    );
  }
  const accounts = await q.query<{ id: number; number: string }>(
    'SELECT id, number FROM bank_accounts WHERE user_id = $1',
    [userId],
  );
  const rows = await q.query<{
    id: number;
    accountId: number;
    date: string;
    amount: number;
    counterAccount: string;
  }>(
    `SELECT id, account_id AS "accountId", date, amount, counter_account AS "counterAccount" FROM bank_tx
     WHERE user_id = $1 AND NOT transfer AND transfer_by IS NULL`,
    [userId],
  );
  const found = findTransfers(rows, new Map(accounts.map((a) => [a.id, a.number])));
  if (found.size) {
    await q.query(`UPDATE bank_tx SET transfer = true, transfer_by = 'auto' WHERE id = ANY($1::bigint[])`, [
      [...found],
    ]);
  }
  return found.size;
}
