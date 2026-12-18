import { Injectable } from '@nestjs/common';
import { Db } from '../db/db.service.js';
import { exportPlan, type Link } from './plan.js';

@Injectable()
export class ExportService {
  constructor(private readonly db: Db) {}

  /** Every row the user owns, found from the foreign keys, so new tables join in by themselves. */
  async everything(userId: number) {
    const links = await this.db.query<Link>(
      `SELECT c.conrelid::regclass::text AS "table", quote_ident(a.attname) AS "column",
              c.confrelid::regclass::text AS parent, quote_ident(k.attname) AS key
       FROM pg_constraint c
       JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
       JOIN pg_attribute k ON k.attrelid = c.confrelid AND k.attnum = c.confkey[1]
       WHERE c.contype = 'f' AND c.confdeltype = 'c' AND cardinality(c.conkey) = 1`,
    );
    const user = await this.db.one(
      'SELECT email, name, household, created_at AS "createdAt" FROM users WHERE id = $1',
      [userId],
    );
    const tables: Record<string, unknown[]> = {};
    for (const { table, where } of exportPlan(links)) {
      const rows = await this.db.query<{ row: Record<string, unknown> }>(
        `SELECT to_jsonb(t) AS row FROM ${table} t WHERE ${where}`,
        [userId],
      );
      tables[table] = rows.map((r) => hideSecrets(r.row));
    }
    return { format: 'bilans-export-1', exportedAt: new Date().toISOString(), user, tables };
  }
}

function hideSecrets(row: Record<string, unknown>) {
  return Object.fromEntries(Object.entries(row).filter(([k]) => !k.endsWith('_hash') && k !== 'user_id'));
}
