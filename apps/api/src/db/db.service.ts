import { Injectable, Logger, type OnApplicationShutdown } from '@nestjs/common';
import pg from 'pg';
import { logLine } from '../common/log.js';

const { types } = pg;
types.setTypeParser(types.builtins.NUMERIC, Number);
types.setTypeParser(types.builtins.INT8, Number);
types.setTypeParser(types.builtins.DATE, (v) => v);
types.setTypeParser(types.builtins.TIMESTAMP, (v) => v.replace(' ', 'T'));

export const databaseUrl = () =>
  process.env['DATABASE_URL'] ?? 'postgres://openfiorino:openfiorino@127.0.0.1:5442/openfiorino';

export interface Queryable {
  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]>;
}

const wrap = (c: pg.Pool | pg.PoolClient): Queryable => ({
  query: async <T>(sql: string, params?: unknown[]) => (await c.query(sql, params)).rows as T[],
});

@Injectable()
export class Db implements Queryable, OnApplicationShutdown {
  /**
   * Compiling a query (JIT) pays off only for ones that run for seconds. With many homes on the server Postgres
   * takes ours for such and spends up to 0.3 s on compiling what then runs in a few milliseconds.
   */
  private readonly pool = new pg.Pool({ options: '-c jit=off', connectionString: databaseUrl() });

  constructor() {
    // The database went away while a connection was idle, e.g. it restarted: the next query opens a new one.
    this.pool.on('error', (e) => new Logger('Db').warn(logLine`connection lost: ${e.message}`));
  }

  query<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T[]> {
    return wrap(this.pool).query<T>(sql, params);
  }

  async one<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T | undefined> {
    return (await this.query<T>(sql, params))[0];
  }

  /** The first row of a query that always returns one, such as `INSERT … RETURNING` or an aggregate. */
  async first<T = Record<string, unknown>>(sql: string, params?: unknown[]): Promise<T> {
    const row = await this.one<T>(sql, params);
    if (!row) throw new Error('The query returned no row.');
    return row;
  }

  /** `dryRun` runs every check and change, then rolls them back: a trial that saves nothing. */
  async tx<T>(fn: (q: Queryable) => Promise<T>, dryRun = false): Promise<T> {
    const client = await this.pool.connect();
    try {
      await client.query('BEGIN');
      const out = await fn(wrap(client));
      await client.query(dryRun ? 'ROLLBACK' : 'COMMIT');
      return out;
    } catch (e) {
      await client.query('ROLLBACK');
      throw e;
    } finally {
      client.release();
    }
  }

  onApplicationShutdown() {
    return this.pool.end();
  }
}
