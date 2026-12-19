import type { Queryable } from '../db/db.service.js';
import { findTransfers } from './engine.js';

/**
 * Marks own transfers of the household among rows nobody decided about yet, each with the account on the
 * other side. Returns the ids of the rows marked.
 * `recheck` first drops every automatic mark, so a pair whose partner is gone stops counting as a transfer.
 * The home accounts and each business are separate books: a payout from a business is the household's income.
 */
export async function detectTransfers(q: Queryable, householdId: number, recheck = false): Promise<number[]> {
  const accounts = await q.query<{ id: number; number: string; owner: number | null; book: string }>(
    `SELECT a.id, a.number, a.user_id AS owner, coalesce(b.id::text, 'home') AS book
     FROM bank_accounts a LEFT JOIN businesses b ON b.account_id = a.id WHERE a.household_id = $1`,
    [householdId],
  );
  const ids = accounts.map((a) => a.id);
  if (recheck) {
    await q.query(
      `UPDATE bank_tx SET transfer = false, transfer_by = NULL, transfer_account_id = NULL WHERE account_id = ANY($1::bigint[]) AND transfer_by = 'auto'`,
      [ids],
    );
  }
  const rows = await q.query<{
    id: number;
    accountId: number;
    date: string;
    amount: number;
    counterAccount: string;
  }>(
    `SELECT id, account_id AS "accountId", date, amount, counter_account AS "counterAccount" FROM bank_tx
     WHERE account_id = ANY($1::bigint[]) AND NOT transfer AND transfer_by IS NULL`,
    [ids],
  );
  const found = new Map<number, number>();
  for (const book of new Set(accounts.map((a) => a.book))) {
    const own = accounts.filter((a) => a.book === book);
    const inBook = new Set(own.map((a) => a.id));
    const marked = findTransfers(
      rows.filter((r) => inBook.has(r.accountId)),
      own,
    );
    for (const [id, other] of marked) found.set(id, other);
  }
  if (found.size) {
    await q.query(
      `UPDATE bank_tx t SET transfer = true, transfer_by = 'auto', transfer_account_id = x.other
       FROM unnest($1::bigint[], $2::bigint[]) AS x(id, other) WHERE t.id = x.id`,
      [[...found.keys()], [...found.values()]],
    );
  }
  return [...found.keys()];
}
