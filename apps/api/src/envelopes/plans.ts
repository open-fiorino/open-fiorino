import { NotFoundException } from '@nestjs/common';
import { shiftMonth } from '../common/dates.js';
import type { Queryable } from '../db/db.service.js';
import { problem } from '../i18n/texts.js';
import { amountAt } from './engine.js';

/** Amounts of a month, for envelopes and jars alike. */
const TABLE = {
  envelope: { table: 'envelope_plans', id: 'envelope_id' },
  jar: { table: 'jar_plans', id: 'jar_id' },
} as const;

/** The person an envelope or jar is for must live in the same household; null is the whole household. */
export async function forPerson(q: Queryable, householdId: number, userId: number | null) {
  if (userId === null) return;
  const [row] = await q.query('SELECT 1 FROM users WHERE id = $1 AND household_id = $2', [
    userId,
    householdId,
  ]);
  if (!row) throw new NotFoundException(problem('common.noPerson'));
}

/** The first month whose money passes on to the next one. `start` sets it in a home that has none yet. */
export async function planFrom(q: Queryable, householdId: number, start?: string): Promise<string | null> {
  const [row] = start
    ? await q.query<{ month: string }>(
        `UPDATE households SET plan_from = coalesce(plan_from, $2::date) WHERE id = $1
         RETURNING to_char(plan_from, 'YYYY-MM') AS month`,
        [householdId, `${start}-01`],
      )
    : await q.query<{ month: string | null }>(
        `SELECT to_char(plan_from, 'YYYY-MM') AS month FROM households WHERE id = $1`,
        [householdId],
      );
  return row?.month ?? null;
}

/**
 * Sets the amount of a month in zloty. `following`: also of all the months after it; otherwise the next one keeps what it
 * would have had.
 */
export async function setAmount(
  q: Queryable,
  kind: keyof typeof TABLE,
  id: number,
  month: string,
  amount: number,
  following: boolean,
): Promise<void> {
  const { table, id: column } = TABLE[kind];
  const put = (m: string, value: number) =>
    q.query(
      `INSERT INTO ${table} (${column}, month, amount) VALUES ($1, $2::date, $3)
       ON CONFLICT (${column}, month) DO UPDATE SET amount = excluded.amount, changed_at = clock_timestamp()`,
      [id, `${m}-01`, value],
    );
  if (following) {
    await q.query(`DELETE FROM ${table} WHERE ${column} = $1 AND month > $2::date`, [id, `${month}-01`]);
  } else {
    const next = shiftMonth(month, 1);
    const rows = await q.query<{ month: string; amount: number }>(
      `SELECT to_char(month, 'YYYY-MM') AS month, amount FROM ${table} WHERE ${column} = $1`,
      [id],
    );
    if (!rows.some((r) => r.month === next)) await put(next, amountAt(rows, next));
  }
  await put(month, amount);
}
