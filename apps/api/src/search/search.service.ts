import { Injectable } from '@nestjs/common';
import { z } from 'zod';
import type { User } from '../auth/auth.service.js';
import { Access, seesPersonal } from '../common/access.js';
import { type ListSpec, Lists } from '../common/list.js';
import { Db } from '../db/db.service.js';
import { TRANSACTIONS } from '../bank/bank.service.js';
import { says } from '../i18n/texts.js';

export const SearchQuery = z.object({
  q: z.string().trim().min(2, says('search.atLeastTwoCharacters')).max(100),
});

/** Hits of one kind; the screen behind the link lists the rest. */
export const LIMIT = 5;

/** The same rows and search columns as the transaction list, so its `q` filter shows them again. */
const FOUND_TRANSACTIONS: ListSpec = {
  ...TRANSACTIONS,
  select: 't.id, t.date, t.amount, t.description, t.counterparty, a.name AS account, a.currency',
};

export interface SearchResult {
  transactions: {
    id: number;
    date: string;
    amount: number;
    description: string;
    counterparty: string;
    account: string;
    currency: string;
  }[];
  instruments: { id: number; symbol: string; name: string }[];
  envelopes: { id: number; name: string }[];
  loans: { id: number; name: string }[];
  accounts: { id: number; name: string }[];
  /** Term deposits seen in full, by their bank. */
  deposits: { id: number; name: string }[];
}

/** `%word%` for ILIKE, with the wildcards inside the word taken literally. */
export function like(word: string): string {
  return `%${word.replace(/[\\%_]/g, '\\$&')}%`;
}

/** SQL: every word (parameters from `$first` on) is found in one of `columns`. */
export function everyWord(columns: string[], words: number, first: number): string {
  return Array.from(
    { length: words },
    (_, i) => `(${columns.map((c) => `${c} ILIKE $${first + i}`).join(' OR ')})`,
  ).join(' AND ');
}

@Injectable()
export class SearchService {
  constructor(
    private readonly db: Db,
    private readonly lists: Lists,
    private readonly access: Access,
  ) {}

  async search(m: User, q: string): Promise<SearchResult> {
    const scope = await this.access.scope(m);
    const words = q.split(/\s+/).filter(Boolean).map(like);
    const n = words.length;
    const [transactions, instruments, envelopes, loans, accounts, deposits] = await Promise.all([
      this.lists.page<SearchResult['transactions'][number]>(FOUND_TRANSACTIONS, scope, {
        page: 1,
        pageSize: LIMIT,
        sort: '-date',
        q,
        filters: {},
      }),
      this.db.query<SearchResult['instruments'][number]>(
        `SELECT i.id, i.symbol, i.name FROM instruments_of($${n + 2}) i
         WHERE EXISTS (SELECT 1 FROM broker_ops o WHERE o.instrument_id = i.id AND o.account_id = ANY($1::bigint[]))
           AND ${everyWord(['i.symbol', 'i.name'], n, 2)}
         ORDER BY i.symbol LIMIT ${LIMIT}`,
        [scope.ids('broker', 'full'), ...words, scope.householdId],
      ),
      this.db.query<SearchResult['envelopes'][number]>(
        `SELECT e.id, e.name FROM envelopes e
         WHERE e.household_id = $1 AND ${seesPersonal('e.user_id', scope.member)}
           AND ${everyWord(['e.name'], n, 2)}
         ORDER BY e.name, e.id LIMIT ${LIMIT}`,
        [scope.householdId, ...words],
      ),
      this.db.query<SearchResult['loans'][number]>(
        `SELECT l.id, l.name FROM loans l
         WHERE l.id = ANY($1::bigint[]) AND ${everyWord(['l.name', 'l.bank'], n, 2)}
         ORDER BY l.name, l.id LIMIT ${LIMIT}`,
        [scope.ids('loan', 'balance'), ...words],
      ),
      this.db.query<SearchResult['accounts'][number]>(
        `SELECT a.id, a.name FROM bank_accounts a
         WHERE a.id = ANY($1::bigint[]) AND ${everyWord(['a.name', 'a.bank'], n, 2)}
         ORDER BY a.name, a.id LIMIT ${LIMIT}`,
        [scope.ids('bank', 'balance'), ...words],
      ),
      this.db.query<SearchResult['deposits'][number]>(
        `SELECT d.id, d.bank AS name FROM deposits d
         WHERE d.id = ANY($1::bigint[]) AND ${everyWord(['d.bank'], n, 2)}
         ORDER BY d.closed_on IS NOT NULL, d.end_on, d.id LIMIT ${LIMIT}`,
        [scope.ids('deposit'), ...words],
      ),
    ]);
    return { transactions: transactions.items, instruments, envelopes, loans, accounts, deposits };
  }
}
