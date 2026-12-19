import type { Queryable } from '../db/db.service.js';
import type { Member } from './access.js';

/** What can be removed and brought back: a table with an `id` and a home. */
export type Removable = 'loans' | 'bank_accounts' | 'broker_accounts';

interface Link {
  table: string;
  column: string;
  parent: string;
  /** `c`: the row goes with its parent; `n`: it stays and loses the link; `a`: the parent cannot go first. */
  onDelete: 'c' | 'n' | 'a';
}

/** Foreign keys to an `id`, from the database itself, so a new table joins in without a change here. */
const links = (q: Queryable) =>
  q.query<Link>(
    `SELECT c.conrelid::regclass::text AS "table", quote_ident(a.attname) AS "column",
            c.confrelid::regclass::text AS parent, c.confdeltype::text AS "onDelete"
     FROM pg_constraint c
     JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
     JOIN pg_attribute k ON k.attrelid = c.confrelid AND k.attnum = c.confkey[1]
     WHERE c.contype = 'f' AND cardinality(c.conkey) = 1 AND k.attname = 'id'
     ORDER BY 1, 2`,
  );

/** Every row that goes with the thing, by its place in the table: valid only inside this transaction. */
async function going(q: Queryable, all: Link[], kind: Removable, id: number) {
  const rows = new Map<string, Set<string>>();
  let next = [{ table: kind as string, ids: [id] }];
  const root = await q.query<{ at: string }>(`SELECT ctid::text AS at FROM ${kind} WHERE id = $1`, [id]);
  rows.set(kind, new Set(root.map((r) => r.at)));
  while (next.length) {
    const found = new Map<string, number[]>();
    for (const { table, ids } of next) {
      for (const l of all.filter((x) => x.parent === table && x.onDelete === 'c')) {
        const known = rows.get(l.table) ?? new Set<string>();
        rows.set(l.table, known);
        const more = await q.query<{ at: string; id: number | null }>(
          `SELECT x.ctid::text AS at, (to_jsonb(x) ->> 'id')::bigint AS id FROM ${l.table} x
           WHERE x.${l.column} = ANY($1::bigint[])`,
          [ids],
        );
        for (const r of more) {
          if (known.has(r.at)) continue;
          known.add(r.at);
          if (r.id !== null) found.set(l.table, [...(found.get(l.table) ?? []), r.id]);
        }
      }
    }
    next = [...found].map(([table, ids]) => ({ table, ids }));
  }
  for (const [table, at] of rows) if (!at.size) rows.delete(table);
  return rows;
}

/** Rows that stay but point at the thing. */
async function loosened(
  q: Queryable,
  all: Link[],
  kind: Removable,
  id: number,
  gone: Map<string, Set<string>>,
) {
  const out: { table: string; column: string; id: number }[] = [];
  for (const l of all.filter((x) => x.parent === kind && x.onDelete === 'n')) {
    const rows = await q.query<{ id: number }>(
      `SELECT id FROM ${l.table} WHERE ${l.column} = $1 AND NOT ctid = ANY($2::tid[])`,
      [id, [...(gone.get(l.table) ?? [])]],
    );
    out.push(...rows.map((r) => ({ table: l.table, column: l.column, id: r.id })));
  }
  return out;
}

export interface Removal {
  /** Rows that would go, by table. */
  goes: Record<string, number>;
  /** Rows that would lose their link, by table. */
  loses: Record<string, number>;
}

/** What removing the thing would take, to say it before. */
export async function removal(q: Queryable, kind: Removable, id: number): Promise<Removal> {
  const all = await links(q);
  const gone = await going(q, all, kind, id);
  const loses: Record<string, number> = {};
  for (const l of await loosened(q, all, kind, id, gone)) loses[l.table] = (loses[l.table] ?? 0) + 1;
  gone.delete(kind);
  return { goes: Object.fromEntries([...gone].map(([t, at]) => [t, at.size])), loses };
}

/** Removes the thing and keeps all of it for a day. Call inside a transaction, after checking access. */
export async function removeKept(q: Queryable, m: Member, kind: Removable, id: number): Promise<void> {
  await q.query(`DELETE FROM removed_things WHERE created_at < now() - interval '1 day'`);
  // Nobody adds a row to the thing between reading it and removing it.
  await q.query(`SELECT 1 FROM ${kind} WHERE id = $1 FOR UPDATE`, [id]);
  const all = await links(q);
  const gone = await going(q, all, kind, id);
  await q.query(
    `INSERT INTO removed_things (kind, id, household_id, user_id, rows, links) VALUES ($1, $2, $3, $4, '{}', $5)
     ON CONFLICT (kind, id) DO UPDATE SET user_id = excluded.user_id, rows = '{}', links = excluded.links,
       created_at = now()`,
    [kind, id, m.householdId, m.id, JSON.stringify(await loosened(q, all, kind, id, gone))],
  );
  for (const [table, at] of gone) {
    // The rows never leave the database, so no number loses a digit on the way.
    await q.query(
      `UPDATE removed_things SET rows = rows || jsonb_build_object($3::text,
         (SELECT jsonb_agg(to_jsonb(x)) FROM ${table} x WHERE x.ctid = ANY($4::tid[])))
       WHERE kind = $1 AND id = $2`,
      [kind, id, table, [...at]],
    );
  }
  await q.query(`DELETE FROM ${kind} WHERE id = $1`, [id]);
}

/** Parents before their children. */
function inOrder(tables: string[], all: Link[]): string[] {
  const out: string[] = [];
  const visit = (t: string) => {
    if (out.includes(t)) return;
    for (const l of all) if (l.table === t && l.parent !== t && tables.includes(l.parent)) visit(l.parent);
    out.push(t);
  };
  tables.forEach(visit);
  return out;
}

/**
 * Brings back what the member removed within a day. Links to things gone meanwhile are left out. `missing`: there
 * is nothing to bring back; `taken`: the same account was added again.
 */
export async function restoreKept(
  q: Queryable,
  m: Member,
  kind: Removable,
  id: number,
): Promise<'done' | 'missing' | 'taken'> {
  const [kept] = await q.query<{ tables: string[]; links: { table: string; column: string; id: number }[] }>(
    `SELECT ARRAY(SELECT jsonb_object_keys(rows)) AS tables, links FROM removed_things
     WHERE kind = $1 AND id = $2 AND user_id = $3 AND household_id = $4 AND created_at > now() - interval '1 day'
     FOR UPDATE`,
    [kind, id, m.id, m.householdId],
  );
  if (!kept) return 'missing';
  const all = await links(q);
  for (const table of inOrder(kept.tables, all)) {
    const own = all.filter((l) => l.table === table);
    const columns = await q.query<{ name: string }>(
      `SELECT quote_ident(attname) AS name FROM pg_attribute
       WHERE attrelid = $1::regclass AND attnum > 0 AND NOT attisdropped AND attgenerated = '' ORDER BY attnum`,
      [table],
    );
    const there = (l: Link) => `EXISTS (SELECT 1 FROM ${l.parent} p WHERE p.id = r.${l.column})`;
    const values = columns.map(({ name }) => {
      const loose = own.find((l) => l.column === name && l.onDelete === 'n');
      return loose ? `CASE WHEN ${there(loose)} THEN r.${name} END` : `r.${name}`;
    });
    const only = own.filter((l) => l.onDelete !== 'n').map((l) => `(r.${l.column} IS NULL OR ${there(l)})`);
    const put = await q.query(
      `INSERT INTO ${table} (${columns.map((c) => c.name).join(', ')}) OVERRIDING SYSTEM VALUE
       SELECT ${values.join(', ')}
       FROM removed_things k, jsonb_populate_recordset(NULL::${table}, k.rows -> $3::text) r
       WHERE k.kind = $1 AND k.id = $2 ${only.map((c) => `AND ${c}`).join(' ')}
       ON CONFLICT DO NOTHING RETURNING 1`,
      [kind, id, table],
    );
    if (table !== kind) continue;
    if (!put.length) return 'taken';
    // Adding it gave the household the usual access; the kept one comes in its place.
    for (const l of all.filter((x) => x.table === 'account_access' && x.parent === kind))
      await q.query(`DELETE FROM account_access WHERE ${l.column} = $1`, [id]);
  }
  const known = all.filter((l) => l.parent === kind && l.onDelete === 'n');
  for (const l of known) {
    const ids = kept.links.filter((k) => k.table === l.table && k.column === l.column).map((k) => k.id);
    if (ids.length)
      await q.query(
        `UPDATE ${l.table} SET ${l.column} = $1 WHERE id = ANY($2::bigint[]) AND ${l.column} IS NULL`,
        [id, ids],
      );
  }
  await q.query('DELETE FROM removed_things WHERE kind = $1 AND id = $2', [kind, id]);
  return 'done';
}
