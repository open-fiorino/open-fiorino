import {
  type Member,
  originHidden,
  ruleHidden,
  seesCategory,
  seesHomeBills,
  seesPersonal,
} from '../common/access.js';

/** A foreign key with ON DELETE CASCADE: `table.column` points at `parent.key`. */
export interface Link {
  table: string;
  column: string;
  parent: string;
  key: string;
}

/** Values a plan may name: `{user}`, `{household}` and the ids of accounts seen in full. */
export type Param = 'user' | 'household' | 'bank' | 'broker' | 'loan' | 'thing' | 'deposit';

/**
 * Where a person's export starts, as a condition on the row's id: the person, the household,
 * and the accounts, loans, things and deposits they see in full.
 */
const ROOTS: Record<string, (id: string) => string> = {
  users: (id) => `${id} = {user}::bigint`,
  households: (id) => `${id} = {household}::bigint`,
  bank_accounts: (id) => `${id} = ANY({bank}::bigint[])`,
  broker_accounts: (id) => `${id} = ANY({broker}::bigint[])`,
  loans: (id) => `${id} = ANY({loan}::bigint[])`,
  things: (id) => `${id} = ANY({thing}::bigint[])`,
  deposits: (id) => `${id} = ANY({deposit}::bigint[])`,
};
const heldInFull = (alias: string) =>
  `${alias}.instrument_id IN (SELECT o.instrument_id FROM broker_ops o WHERE o.account_id = ANY({broker}::bigint[]))`;

/**
 * Rows a table keeps out although their parents are taken: purchases hidden from the person and what was made
 * from them, uploads of other
 * people that brought no account (only their author sees them), notes and typed prices of shares held only in hidden accounts, and
 * envelopes, jars and payments a child does not see, and categories only somebody else knows of.
 */
const EXCEPT: Record<string, (alias: string, m: Member) => string> = {
  categories: (alias) => seesCategory(`${alias}.id`, '{user}'),
  bank_tx: (alias) => `NOT tx_hidden_from(${alias}.id, {user}::bigint)`,
  category_rules: (alias) => `NOT ${ruleHidden(alias, '{user}')}`,
  bills: (alias, m) =>
    `NOT ${originHidden(alias, '{user}')} AND (${alias}.account_id IS NOT NULL OR ${seesHomeBills(m)})`,
  envelopes: (alias, m) => seesPersonal(`${alias}.user_id`, m),
  jars: (alias, m) => seesPersonal(`${alias}.user_id`, m),
  imports: (alias) =>
    `(${alias}.bank_account_id IS NOT NULL OR ${alias}.broker_account_id IS NOT NULL OR ${alias}.user_id = {user}::bigint)`,
  instrument_notes: heldInFull,
  typed_prices: heldInFull,
};
/** Described in the export's header, not as tables. */
const HEADER = new Set(['users', 'households']);
/**
 * Sign-in sessions, recovery codes, answers kept for repeated requests and what can still be undone only make sense
 * on this server; invitations are for the owner's screen alone. Notes for badges change by the export itself.
 */
const SKIP = new Set([
  'sessions',
  'recovery_codes',
  'request_answers',
  'removed_things',
  'envelope_next_undo',
  'invites',
  'access_links',
  'sign_in_steps',
  'badge_deeds',
]);

/**
 * Which rows of which table belong in a person's export: the roots, then every table that cascades
 * from one of them, and so on. A row is taken when each of its cascading parents is taken too, so a
 * transaction of a hidden account stays out even though its upload is the household's.
 * Each `where` is a SQL condition on alias `t` with `{param}` placeholders.
 */
export function exportPlan(links: Link[], m: Member): { table: string; where: string }[] {
  const taken = new Set(Object.keys(ROOTS));
  const order: string[] = [...taken];
  for (let grew = true; grew;) {
    grew = false;
    for (const l of links) {
      if (taken.has(l.table) || SKIP.has(l.table) || !taken.has(l.parent)) continue;
      taken.add(l.table);
      order.push(l.table);
      grew = true;
    }
  }
  const where = (table: string, alias: string, depth: number): string => {
    const root = ROOTS[table];
    if (root) return root(`${alias}.id`);
    const except = EXCEPT[table] ? [EXCEPT[table](alias, m)] : [];
    return links
      .filter((l) => l.table === table && taken.has(l.parent))
      .map((l) => {
        const column = `${alias}.${l.column}`;
        const inParent =
          ROOTS[l.parent] && l.key === 'id'
            ? ROOTS[l.parent](column)
            : `${column} IN (SELECT p${depth}.${l.key} FROM ${l.parent} p${depth} WHERE ${where(l.parent, `p${depth}`, depth + 1)})`;
        return `(${column} IS NULL OR ${inParent})`;
      })
      .concat(except)
      .join(' AND ');
  };
  return order.filter((t) => !HEADER.has(t)).map((table) => ({ table, where: where(table, 't', 0) }));
}

/** Turns `{param}` placeholders into `$n`, binding only the values the query uses. */
export function bindParams(sql: string, values: Record<Param, unknown>): { sql: string; params: unknown[] } {
  const names: Param[] = [];
  const out = sql.replace(/\{(user|household|bank|broker|loan|thing|deposit)\}/g, (_, name: Param) => {
    if (!names.includes(name)) names.push(name);
    return `$${names.indexOf(name) + 1}`;
  });
  return { sql: out, params: names.map((n) => values[n]) };
}

/** An own transfer whose other side the person does not see is an ordinary expense or income for them. */
export function asSeen(row: Record<string, unknown>, seen: Set<number>) {
  const other = row.transfer_account_id;
  if (other === null || other === undefined || seen.has(Number(other))) return row;
  return {
    ...row,
    transfer: false,
    transfer_by: null,
    transfer_account_id: null,
    transfer_tx_id: null,
    transfer_alone: false,
  };
}

/** A single-column foreign key to an account or a loan: `table.column` holds its id. */
export interface Ref {
  table: string;
  column: string;
  parent: string;
}

const KIND: Record<string, Param> = {
  bank_accounts: 'bank',
  broker_accounts: 'broker',
  loans: 'loan',
  things: 'thing',
  deposits: 'deposit',
};

/** Blanks every id of an account or loan the person does not see; `seen` holds the ids they see, by kind. */
export function blankHidden(
  table: string,
  row: Record<string, unknown>,
  refs: Ref[],
  seen: Partial<Record<Param, Set<number>>>,
) {
  let out = row;
  for (const r of refs) {
    const kind = KIND[r.parent];
    const id = out[r.column];
    if (r.table !== table || !kind || id === null || id === undefined || seen[kind]?.has(Number(id)))
      continue;
    out = { ...out, [r.column]: null };
  }
  return out;
}
