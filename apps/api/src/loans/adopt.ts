import type { Queryable } from '../db/db.service.js';

/**
 * Gives a loan the account it is paid from when the files say it: at least two installments of the bank's list went
 * out of one account on the same day in the same amount. Only for loans without an account, and only of the same
 * person or shared by the home. Runs after either file, so their order does not matter.
 */
export async function adoptAccounts(q: Queryable, householdId: number): Promise<number[]> {
  const rows = await q.query<{ id: number }>(
    `UPDATE loans l SET account_id = x.account FROM (
       SELECT h.loan_id, min(t.account_id) AS account
       FROM loan_history h
       JOIN loans o ON o.id = h.loan_id AND o.account_id IS NULL AND o.household_id = $1
       JOIN bank_accounts a ON a.household_id = o.household_id
         AND (a.user_id IS NULL OR a.user_id IS NOT DISTINCT FROM o.user_id)
       JOIN bank_tx t ON t.account_id = a.id AND t.date = h.date AND t.amount = -h.payment
       GROUP BY h.loan_id
       HAVING count(DISTINCT t.account_id) = 1 AND count(DISTINCT h.date) >= 2) x
     WHERE l.id = x.loan_id RETURNING l.id`,
    [householdId],
  );
  return rows.map((r) => r.id);
}
