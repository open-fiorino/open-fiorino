import { Injectable } from '@nestjs/common';
import { Access, type Member, txJson } from '../common/access.js';
import { Db } from '../db/db.service.js';
import { asSeen, bindParams, blankHidden, exportPlan, type Link, type Ref } from './plan.js';

@Injectable()
export class ExportService {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
  ) {}

  /**
   * Everything the person sees in full: their own rows, the household's envelopes and categories,
   * and the accounts and loans open to them. Found from the foreign keys, so new tables join in by themselves.
   */
  async everything(m: Member) {
    const links = await this.db.query<Link>(
      `SELECT c.conrelid::regclass::text AS "table", quote_ident(a.attname) AS "column",
              c.confrelid::regclass::text AS parent, quote_ident(k.attname) AS key
       FROM pg_constraint c
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
       JOIN pg_attribute k ON k.attrelid = c.confrelid AND k.attnum = c.confkey[1]
       WHERE c.contype = 'f' AND c.confdeltype = 'c' AND cardinality(c.conkey) = 1`,
    );
    const refs = await this.db.query<Ref>(
      `SELECT c.conrelid::regclass::text AS "table", a.attname AS "column", c.confrelid::regclass::text AS parent
       FROM pg_constraint c
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
       WHERE c.contype = 'f' AND cardinality(c.conkey) = 1
         AND c.confrelid::regclass::text IN ('bank_accounts', 'broker_accounts', 'loans', 'things', 'deposits')`,
    );
    const user = await this.db.one(
      `SELECT u.email, u.name, h.name AS household, u.role, u.created_at AS "createdAt"
       FROM users u JOIN households h ON h.id = u.household_id WHERE u.id = $1`,
      [m.id],
    );
    const scope = (await this.access.scope(m)).whole;
    const values = {
      user: m.id,
      household: m.householdId,
      bank: scope.ids('bank'),
      broker: scope.ids('broker'),
      loan: scope.ids('loan'),
      thing: scope.ids('thing'),
      deposit: scope.ids('deposit'),
    };
    const seen = new Set(scope.ids('bank', 'balance'));
    const visible = {
      bank: seen,
      broker: new Set(scope.ids('broker', 'balance')),
      loan: new Set(scope.ids('loan', 'balance')),
      thing: new Set(scope.ids('thing', 'balance')),
      deposit: new Set(scope.ids('deposit', 'balance')),
    };
    const tables: Record<string, unknown[]> = {};
    for (const { table, where } of exportPlan(links, m)) {
      const row = table === 'bank_tx' ? txJson('t', '{user}') : 'to_jsonb(t)';
      // In one order every time, so two files can be compared.
      const q = bindParams(
        `SELECT ${row} AS row FROM ${table} t WHERE ${where} ORDER BY to_jsonb(t) -> 'id', to_jsonb(t)`,
        values,
      );
      const rows = await this.db.query<{ row: Record<string, unknown> }>(q.sql, q.params);
      tables[table] = rows.map((r) =>
        hideSecrets(blankHidden(table, table === 'bank_tx' ? asSeen(r.row, seen) : r.row, refs, visible)),
      );
    }
    return { format: 'openfiorino-export-1', exportedAt: new Date().toISOString(), user, tables };
  }
}

/** Where a rule or a payment came from, from whom it was hidden, and what a passkey or an account of a provider is: for the server alone. */
const INNER = new Set([
  'user_id',
  'household_id',
  'created_by',
  'members',
  'tx_ids',
  'gone_from',
  'key_id',
  'public_key',
  'sign_count',
  'transports',
  'sub',
]);

function hideSecrets(row: Record<string, unknown>) {
  return Object.fromEntries(
    Object.entries(row).filter(([k]) => !k.endsWith('_hash') && !k.endsWith('_secret') && !INNER.has(k)),
  );
}
