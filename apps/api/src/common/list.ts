import { Injectable } from '@nestjs/common';
import { z, type ZodType } from 'zod';
import { Db } from '../db/db.service.js';
import { ValidQuery } from './zod.js';

/** One query-string filter: how to read it and which SQL condition it becomes (`?` is the value). */
export interface Filter {
  schema: ZodType;
  sql: string;
}

const isoDate = z.iso.date('Podaj datę jako RRRR-MM-DD');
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
  from: string;
  /** Column with the owner's id. Every list is limited to the signed-in user. */
  owner: string;
  /** Unique column that settles ties, so pages never overlap. */
  key: string;
  /** Public sort name -> SQL expression. */
  sort: Record<string, string>;
  /** Public sort name, `-` in front for descending. */
  defaultSort: string;
  /** Columns searched by `q`. */
  search?: string[];
  filters?: Record<string, Filter>;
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
  constructor(private readonly db: Db) {}

  async page<T>(spec: ListSpec, userId: number, query: ListQuery): Promise<Page<T>> {
    const { params, bind, condition } = this.where(spec, userId, query);
    const desc = query.sort.startsWith('-');
    const dir = desc ? 'DESC' : 'ASC';
    const column = spec.sort[query.sort.replace(/^-/, '')];
    const [count] = await this.db.query<{ n: number }>(
      `SELECT count(*) AS n FROM ${spec.from} WHERE ${condition}`,
      params.slice(),
    );
    const items = await this.db.query<T>(
      `SELECT ${spec.select} FROM ${spec.from} WHERE ${condition}
       ORDER BY ${column} ${dir} NULLS LAST, ${spec.key} ${dir}
       LIMIT ${bind(query.pageSize)} OFFSET ${bind((query.page - 1) * query.pageSize)}`,
      params,
    );
    return { items, total: count.n, page: query.page, pageSize: query.pageSize };
  }

  /** One row of aggregates (`select`) over everything the same query would list. */
  async totals<T>(spec: ListSpec, userId: number, query: ListQuery, select: string): Promise<T> {
    const { params, condition } = this.where(spec, userId, query);
    const [row] = await this.db.query<T>(`SELECT ${select} FROM ${spec.from} WHERE ${condition}`, params);
    return row;
  }

  private where(spec: ListSpec, userId: number, query: ListQuery) {
    const params: unknown[] = [userId];
    const bind = (v: unknown) => `$${params.push(v)}`;
    const where = [`${spec.owner} = $1`];
    for (const [name, value] of Object.entries(query.filters)) {
      where.push(spec.filters![name].sql.replace('?', () => bind(value)));
    }
    if (query.q && spec.search?.length) {
      for (const word of query.q.split(/\s+/)) {
        const p = bind(`%${word.replace(/[\\%_]/g, '\\$&')}%`);
        where.push(`(${spec.search.map((c) => `${c} ILIKE ${p}`).join(' OR ')})`);
      }
    }
    return { params, bind, condition: where.join(' AND ') };
  }
}
