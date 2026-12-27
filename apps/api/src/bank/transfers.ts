import type { Queryable } from '../db/db.service.js';
import { hiddenFrom } from '../common/access.js';
import { pairTransfers, partnerOf } from './engine.js';

const NOT_TRANSFER =
  'transfer = false, transfer_account_id = NULL, transfer_tx_id = NULL, transfer_alone = false';

/**
 * Marks own transfers of the household among rows nobody decided about yet, each with the account on the
 * other side and the row there, and pairs transfers that wait for their other side. Returns the ids of the rows marked.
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
    const cleared = await q.query<{ id: number }>(
      `UPDATE bank_tx SET ${NOT_TRANSFER}, transfer_by = NULL
       WHERE account_id = ANY($1::bigint[]) AND transfer_by = 'auto' RETURNING id`,
      [ids],
    );
    await q.query('UPDATE bank_tx SET transfer_tx_id = NULL WHERE transfer_tx_id = ANY($1::bigint[])', [
      cleared.map((c) => c.id),
    ]);
  }
  const rows = await q.query<{
    id: number;
    accountId: number;
    date: string;
    amount: number;
    counterAccount: string;
    waitsFor: number | null;
    by: 'auto' | 'user' | null;
  }>(
    `SELECT id, account_id AS "accountId", date, amount, counter_account AS "counterAccount",
            CASE WHEN transfer THEN transfer_account_id END AS "waitsFor", transfer_by AS by
     FROM bank_tx
     WHERE account_id = ANY($1::bigint[])
       AND ((NOT transfer AND transfer_by IS NULL)
            OR (transfer AND transfer_account_id IS NOT NULL AND transfer_tx_id IS NULL AND NOT transfer_alone))`,
    [ids],
  );
  const found = pairTransfers(
    rows.map((r) => ({ ...r, waitsFor: r.waitsFor ?? undefined })),
    accounts,
  );
  const byId = new Map(rows.map((r) => [r.id, r]));
  const marked = [...found].filter(([id]) => byId.get(id)!.waitsFor === null);
  const waiting = [...found].filter(([id]) => byId.get(id)!.waitsFor !== null);
  if (marked.length) {
    await q.query(
      `UPDATE bank_tx t SET transfer = true, transfer_by = x.by, transfer_account_id = x.other, transfer_tx_id = x.partner
       FROM unnest($1::bigint[], $2::bigint[], $3::bigint[], $4::text[]) AS x(id, other, partner, by) WHERE t.id = x.id`,
      [
        marked.map(([id]) => id),
        marked.map(([, s]) => s.account),
        marked.map(([, s]) => s.partner),
        // A row that pairs with a choice made by hand is the same choice.
        marked.map(([, s]) => (s.partner !== null && byId.get(s.partner)?.by) || 'auto'),
      ],
    );
  }
  if (waiting.length) {
    await q.query(
      `UPDATE bank_tx t SET transfer_tx_id = x.partner
       FROM unnest($1::bigint[], $2::bigint[]) AS x(id, partner) WHERE t.id = x.id`,
      [waiting.map(([id]) => id), waiting.map(([, s]) => s.partner)],
    );
  }
  return marked.map(([id]) => id);
}

/**
 * The other sides of rows `ids` that are not among them stop being paired with them: in accounts in `writable` they are
 * no longer transfers, as decided by hand; elsewhere they only lose the row they pointed at and keep their own mark.
 */
async function release(q: Queryable, ids: number[], writable: number[]): Promise<void> {
  await q.query(
    `UPDATE bank_tx SET transfer_tx_id = NULL
     WHERE account_id <> ALL($2::bigint[]) AND id <> ALL($1::bigint[])
       AND id IN (SELECT transfer_tx_id FROM bank_tx WHERE id = ANY($1::bigint[]))`,
    [ids, writable],
  );
  await q.query(
    `UPDATE bank_tx SET ${NOT_TRANSFER}, transfer_by = 'user'
     WHERE transfer AND account_id = ANY($2::bigint[]) AND id <> ALL($1::bigint[])
       AND id IN (SELECT transfer_tx_id FROM bank_tx WHERE id = ANY($1::bigint[]))`,
    [ids, writable],
  );
}

/** Rows `ids` are no longer transfers, as decided by hand, and neither is the other side of each in `writable`. */
export async function endTransfers(q: Queryable, ids: number[], writable: number[]): Promise<void> {
  await release(q, ids, writable);
  await q.query(
    `UPDATE bank_tx SET ${NOT_TRANSFER}, transfer_by = 'user' WHERE transfer AND id = ANY($1::bigint[])`,
    [ids],
  );
}

/**
 * Rows `ids` were sent to or came from account `to` (null: an account outside the app), as chosen by hand. Each takes
 * the matching row of that account as its other side when there is one, and that row the same choice.
 * Rows hidden from `viewer` and accounts outside `writable` are never changed: a choice for such an account stays alone.
 */
export async function chooseTransfer(
  q: Queryable,
  ids: number[],
  to: number | null,
  viewer: number,
  writable: number[],
): Promise<void> {
  const rows = await q.query<{
    id: number;
    accountId: number;
    date: string;
    amount: number;
    keep: boolean;
  }>(
    `SELECT id, account_id AS "accountId", date, amount,
            transfer AND transfer_account_id IS NOT DISTINCT FROM $2::bigint AND transfer_tx_id IS NOT NULL AS keep
     FROM bank_tx WHERE id = ANY($1::bigint[]) ORDER BY date, id`,
    [ids, to],
  );
  const kept = rows.filter((r) => r.keep).map((r) => r.id);
  const changed = rows.filter((r) => !r.keep);
  await q.query(
    `UPDATE bank_tx SET transfer_by = 'user'
     WHERE id = ANY($1::bigint[])
       OR (account_id = ANY($2::bigint[]) AND id IN (SELECT transfer_tx_id FROM bank_tx WHERE id = ANY($1::bigint[])))`,
    [kept, writable],
  );
  await release(
    q,
    changed.map((r) => r.id),
    writable,
  );
  const alone = to !== null && !writable.includes(to);
  await q.query(
    `UPDATE bank_tx SET transfer = true, transfer_by = 'user', transfer_account_id = $2, transfer_tx_id = NULL,
       transfer_alone = $3
     WHERE id = ANY($1::bigint[])`,
    [changed.map((r) => r.id), to, alone],
  );
  if (to === null || alone || !changed.length) return;
  const free = await q.query<{
    id: number;
    accountId: number;
    date: string;
    amount: number;
    from: number | null;
  }>(
    `SELECT id, account_id AS "accountId", date, amount, transfer_account_id AS "from" FROM bank_tx
     WHERE account_id = $1 AND transfer_tx_id IS NULL AND id <> ALL($2::bigint[])
       AND (NOT transfer OR transfer_account_id = ANY($3::bigint[])) AND NOT ${hiddenFrom('id', '$4')}`,
    [to, ids, [...new Set(changed.map((r) => r.accountId))], viewer],
  );
  const pairs: [number, number, number][] = [];
  for (const r of changed) {
    const open = free.filter(
      (f) => (f.from === null || f.from === r.accountId) && !pairs.some((p) => p[1] === f.id),
    );
    const partner = partnerOf(r, to, open);
    if (partner !== null) pairs.push([r.id, partner, r.accountId]);
  }
  if (!pairs.length) return;
  await q.query(
    `UPDATE bank_tx t SET transfer = true, transfer_by = 'user', transfer_account_id = x.account, transfer_tx_id = x.other,
       transfer_alone = false
     FROM unnest($1::bigint[], $2::bigint[], $3::bigint[]) AS x(id, other, account) WHERE t.id = x.id`,
    [
      [...pairs.map((p) => p[0]), ...pairs.map((p) => p[1])],
      [...pairs.map((p) => p[1]), ...pairs.map((p) => p[0])],
      [...pairs.map(() => to), ...pairs.map((p) => p[2])],
    ],
  );
}
