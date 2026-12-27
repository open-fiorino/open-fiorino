import { Injectable } from '@nestjs/common';
import { z, type ZodType } from 'zod';
import { Db } from '../db/db.service.js';
import { Access, type Kind, type Member, type Need, Scope, seenTx } from './access.js';
import { ValidQuery } from './zod.js';
import { says } from '../i18n/texts.js';

/** One query-string filter: how to read it and which SQL condition it becomes (`?` is the value). */
export interface Filter {
  schema: ZodType;
  sql: string;
}

const isoDate = z.iso.date(says('common.dateFormat'));
const list = (item: ZodType) =>
  z.preprocess((v) => (typeof v === 'string' ? v.split(',').filter(Boolean) : v), z.array(item).max(100));

export const filter = {
  id: (column: string): Filter => ({
    schema: z.coerce.number().int().positive(),
    sql: `${column} = ?::bigint`,
  }),
  oneOf: (column: string, values: readonly [string, ...string[]]): Filter => ({
    schema: list(z.enum(values)),
    sql: `${column} = ANY(?::text[])`,
  }),
  /** Changes only how the rows are shown; the service reads it from `query.filters`. */
  option: (values: readonly [string, ...string[]]): Filter => ({
    schema: z.enum(values),
    sql: '?::text IS NOT NULL',
  }),
  dateFrom: (column: string): Filter => ({ schema: isoDate, sql: `${column}::date >= ?::date` }),
  dateTo: (column: string): Filter => ({ schema: isoDate, sql: `${column}::date <= ?::date` }),
  min: (column: string): Filter => ({ schema: z.coerce.number(), sql: `${column} >= ?::numeric` }),
  max: (column: string): Filter => ({ schema: z.coerce.number(), sql: `${column} <= ?::numeric` }),
  /** `true` or `false` picks one of two conditions without a value. */
  flag: (whenTrue: string): Filter => ({
    schema: z.enum(['true', 'false']).transform((v) => v === 'true'),
    sql: `(${whenTrue}) = ?::boolean`,
  }),
};

export interface ListSpec {
  select: string;
  /** A function when the rows depend on who asks, e.g. `s.bankTx()` in place of `bank_tx`. */
  from: string | ((s: ScopeSql) => string);
  /** Which rows the member may see, built only from the helpers of `ScopeSql`. */
  scope: (s: ScopeSql) => string;
  /** Unique column that settles ties, so pages never overlap. */
  key: string;
  /** Public sort name -> SQL expression. */
  sort: Record<string, string>;
  /** Public sort name, `-` in front for descending. */
  defaultSort: string;
  /** Columns searched by `q`. */
  search?: string[];
  filters?: Record<string, Filter>;
  /**
   * A row that stands for the same thing as another row: `of` gives the key of that one, and the row is left out
   * while that one is listed with the same filters. The filter named in `unless` lists both.
   */
  twin?: { of: string; unless: string };
}

export interface ListQuery {
  page: number;
  pageSize: number;
  sort: string;
  q?: string;
  filters: Record<string, unknown>;
}

export interface Page<T> {
  items: T[];
  total: number;
  page: number;
  pageSize: number;
}

/** Conditions that limit a list to what the member sees, decided by `Access`. */
export interface ScopeSql {
  /** Rows of the member's household. */
  household(column: string): string;
  /** Rows of accounts the member may use for `need` (default: sees in full). */
  accounts(kind: Kind, column: string, need?: Need): string;
  /** Rows of the member as a person. */
  member(column: string): string;
  /** Bank transactions as the member sees them, in place of `bank_tx`. */
  bankTx(): string;
  /** The member's id as a bigint value. */
  viewer(): string;
}

const BASE = ['page', 'pageSize', 'sort', 'q'];

export function listSchema(spec: ListSpec): ZodType<ListQuery> {
  const sorts = Object.keys(spec.sort).flatMap((s) => [s, `-${s}`]);
  const filters = Object.fromEntries(
    Object.entries(spec.filters ?? {}).map(([k, f]) => [k, f.schema.optional()]),
  );
  return z
    .strictObject({
      page: z.coerce.number().int().min(1).max(100_000).default(1),
      pageSize: z.coerce.number().int().min(1).max(200).default(50),
      sort: z.enum(sorts as [string, ...string[]]).default(spec.defaultSort),
      q: z.string().trim().max(100).optional(),
      ...filters,
    })
    .transform((v) => {
      const all = v as Record<string, unknown>;
      return {
        page: v.page,
        pageSize: v.pageSize,
        sort: v.sort,
        q: v.q || undefined,
        filters: Object.fromEntries(
          Object.entries(all).filter(([k, x]) => !BASE.includes(k) && x !== undefined),
        ),
      };
    }) as unknown as ZodType<ListQuery>;
}

/** Paging, sorting, search and filters of a list endpoint, read from the query string. */
export const ListParams = (spec: ListSpec) => ValidQuery(listSchema(spec));

@Injectable()
export class Lists {
  constructor(
    private readonly db: Db,
    private readonly access: Access,
  ) {}

  async page<T>(spec: ListSpec, who: Member | Scope, query: ListQuery): Promise<Page<T>> {
    const { params, bind, condition, from } = await this.where(spec, who, query);
    const desc = query.sort.startsWith('-');
    const dir = desc ? 'DESC' : 'ASC';
    const column = spec.sort[query.sort.replace(/^-/, '')];
    const [count] = await this.db.query<{ n: number }>(
      `SELECT count(*) AS n FROM ${from} WHERE ${condition}`,
      params.slice(),
    );
    const items = await this.db.query<T>(
      `SELECT ${spec.select} FROM ${from} WHERE ${condition}
       ORDER BY ${column} ${dir} NULLS LAST, ${spec.key} ${dir}
       LIMIT ${bind(query.pageSize)} OFFSET ${bind((query.page - 1) * query.pageSize)}`,
      params,
    );
    return { items, total: count.n, page: query.page, pageSize: query.pageSize };
  }

  /** One row of aggregates (`select`) over everything the same query would list. */
  async totals<T>(spec: ListSpec, who: Member | Scope, query: ListQuery, select: string): Promise<T> {
    const { params, condition, from } = await this.where(spec, who, query);
    const [row] = await this.db.query<T>(`SELECT ${select} FROM ${from} WHERE ${condition}`, params);
    return row;
  }

  /** Aggregates (`select`) per value of `group` over everything the same query would list, in its order. */
  async groups<T>(spec: ListSpec, who: Member | Scope, query: ListQuery, select: string, group: string) {
    const { params, from, condition } = await this.where(spec, who, query);
    return this.db.query<T>(
      `SELECT ${select} FROM ${from} WHERE ${condition} GROUP BY ${group} ORDER BY ${group}`,
      params,
    );
  }

  private async where(spec: ListSpec, who: Member | Scope, query: ListQuery) {
    const scope = who instanceof Scope ? who : await this.access.scope(who);
    const params: unknown[] = [];
    const bind = (v: unknown) => `$${params.push(v)}`;
    const sql: ScopeSql = {
      household: (c) => `${c} = ${bind(scope.householdId)}::bigint`,
      accounts: (kind, c, need) => `${c} = ANY(${bind(scope.ids(kind, need))}::bigint[])`,
      member: (c) => `${c} = ${bind(scope.member.id)}::bigint`,
      bankTx: () => seenTx(bind(scope.member.id)),
      viewer: () => `${bind(scope.member.id)}::bigint`,
    };
    const from = typeof spec.from === 'string' ? spec.from : spec.from(sql);
    const where = [`(${spec.scope(sql)})`];
    for (const [name, value] of Object.entries(query.filters)) {
      where.push(spec.filters![name].sql.replace('?', () => bind(value)));
    }
    if (query.q && spec.search?.length) {
      for (const word of query.q.split(/\s+/)) {
        const p = bind(`%${word.replace(/[\\%_]/g, '\\$&')}%`);
        where.push(`(${spec.search.map((c) => `${c} ILIKE ${p}`).join(' OR ')})`);
      }
    }
    const condition = where.join(' AND ');
    if (!spec.twin || spec.twin.unless in query.filters) return { params, bind, from, condition };
    const listed = `SELECT ${spec.key} FROM ${from} WHERE ${condition}`;
    return {
      params,
      bind,
      from,
      condition: `${condition} AND (${spec.twin.of} IS NULL OR ${spec.twin.of} NOT IN (${listed}))`,
    };
  }
}
