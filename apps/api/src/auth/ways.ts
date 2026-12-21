import { ConflictException, Injectable } from '@nestjs/common';
import { CannotStart } from '../common/cannot-start.js';
import { Db, type Queryable } from '../db/db.service.js';
import { problem } from '../i18n/texts.js';

type Env = Record<string, string | undefined>;

/** A way of signing in. What differs between them is told here once; everything else asks `Ways`. */
export interface Way {
  name: string;
  /** SQL on `users u`: whether the person has it. */
  has: (env: Env) => string;
  /** One sentence about a setting it cannot work without. */
  lacks?: (env: Env) => string | undefined;
}

export type WayName = 'password';

const WAYS: readonly Way[] = [{ name: 'password', has: () => 'u.password_hash IS NOT NULL' }];

/** The ways switched on, as `SIGN_IN_METHODS` lists them; the password when it says nothing. */
export function chosenWays(env: Env = process.env, known = WAYS): Way[] {
  const all = known.map((w) => w.name).join(', ');
  const names = (env['SIGN_IN_METHODS'] ?? 'password').split(',').flatMap((n) => n.trim() || []);
  if (!names.length)
    throw new CannotStart(`SIGN_IN_METHODS is empty, so nobody could sign in. Give one or more of: ${all}.`);
  return [...new Set(names)].map((name) => {
    const way = known.find((w) => w.name === name);
    if (!way) throw new CannotStart(`SIGN_IN_METHODS has "${name}". The app knows: ${all}.`);
    const lacks = way.lacks?.(env);
    if (lacks) throw new CannotStart(`SIGN_IN_METHODS has "${name}". ${lacks}`);
    return way;
  });
}

/** SQL: names of the ways person `u` has, also of those switched off. */
export const waysOf = (env: Env = process.env, known = WAYS) =>
  `array_remove(ARRAY[${known.map((w) => `CASE WHEN ${w.has(env)} THEN '${w.name}' END`).join(', ')}], NULL)`;

/** Has ways to sign in, but none that is on. An account that never had one waits for its first link. */
export const isCutOff = (has: string[], on: string[]) => has.length > 0 && !has.some((w) => on.includes(w));

/**
 * People whom a change of `SIGN_IN_METHODS` would silently lock out stop the start, unless the administrator says it
 * is meant so; then their ids are returned.
 */
export async function lockedOut(q: Queryable, env: Env = process.env, known = WAYS): Promise<number[]> {
  const on = chosenWays(env, known).map((w) => w.name);
  const people = await q.query<{ id: number; has: string[] }>(
    `SELECT u.id, ${waysOf(env, known)} AS has FROM users u ORDER BY u.id`,
  );
  const out = people.filter((p) => isCutOff(p.has, on));
  if (out.length && env['SIGN_IN_CUT_OFF'] !== 'allow') {
    const before = known.map((w) => w.name).filter((w) => out.some((p) => p.has.includes(w)));
    const ids = out.slice(0, 20).map((p) => p.id);
    throw new CannotStart(
      `With SIGN_IN_METHODS=${on.join(',')} nobody could sign in to ${out.length} of the accounts: ${ids.join(', ')}${out.length > ids.length ? '…' : ''}. ` +
        `They have only: ${before.join(', ')}. Switch it on again, or set SIGN_IN_CUT_OFF=allow when nobody uses these accounts. "bilans accounts" lists them.`,
    );
  }
  return out.map((p) => p.id);
}

/** The one place that knows which ways of signing in the server allows and which of them a person has. */
@Injectable()
export class Ways {
  private readonly chosen = chosenWays();

  constructor(private readonly db: Db) {}

  on(name: string): boolean {
    return this.chosen.some((w) => w.name === name);
  }

  /** For screens before signing in: names only, never a setting. */
  offered(): { name: string }[] {
    return this.chosen.map(({ name }) => ({ name }));
  }

  /** What the person can sign in with now. */
  async of(userId: number, q: Queryable = this.db): Promise<string[]> {
    const [row] = await q.query<{ has: string[] }>(`SELECT ${waysOf()} AS has FROM users u WHERE u.id = $1`, [
      userId,
    ]);
    return (row?.has ?? []).filter((w) => this.on(w));
  }

  /**
   * Takes a way of signing in away from the person. The last one that is on stays: `work` is undone then. The lock on
   * the person makes two requests at once wait for each other.
   */
  remove<T>(userId: number, work: (q: Queryable) => Promise<T>): Promise<T> {
    return this.db.tx(async (q) => {
      await q.query('SELECT 1 FROM users WHERE id = $1 FOR UPDATE', [userId]);
      const done = await work(q);
      if (!(await this.of(userId, q)).length) throw new ConflictException(problem('auth.lastWay'));
      return done;
    });
  }
}
