import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { ConflictException, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { detectTransfers } from '../bank/transfers.js';
import { type Member, ROLES } from '../common/access.js';
import { Db } from '../db/db.service.js';

const kdf = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export const SESSION_DAYS = 30;

export interface User extends Member {
  email: string;
  name: string;
  household: string;
}

const FIELDS = 'u.id, u.email, u.name, h.name AS household, u.household_id AS "householdId", u.role';
const USERS = 'users u JOIN households h ON h.id = u.household_id';

export async function hashPassword(pw: string): Promise<string> {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}:${(await kdf(pw, salt, 64)).toString('hex')}`;
}

export async function checkPassword(pw: string, stored: string): Promise<boolean> {
  const [salt, hash] = stored.split(':').map((x) => Buffer.from(x, 'hex'));
  return timingSafeEqual(await kdf(pw, salt, 64), hash);
}

@Injectable()
export class AuthService {
  private readonly dummy = hashPassword('unknown-user');
  private readonly failures = new Map<string, { count: number; until: number }>();

  constructor(private readonly db: Db) {}

  /** SIGNUP: `first` (default) stops after the first account, `open` lets anyone in, `closed` nobody. */
  async signup(): Promise<{ open: boolean; first: boolean }> {
    const mode = process.env['SIGNUP'] ?? 'first';
    const first = !(await this.db.one('SELECT 1 FROM users LIMIT 1'));
    return { open: mode === 'open' || (mode === 'first' && first), first };
  }

  async register(email: string, password: string, name: string): Promise<User> {
    if (!(await this.signup()).open) {
      throw new ForbiddenException('Zakładanie nowych kont jest wyłączone na tym serwerze.');
    }
    const hash = await hashPassword(password);
    return this.db.tx(async (q) => {
      const [user] = await q.query<User>(
        `WITH h AS (INSERT INTO households DEFAULT VALUES RETURNING id, name),
              u AS (INSERT INTO users (email, name, password_hash, household_id, role)
                    SELECT $1, $2, $3, h.id, 'owner' FROM h ON CONFLICT DO NOTHING RETURNING *)
         SELECT ${FIELDS} FROM u JOIN h ON h.id = u.household_id`,
        [email, name, hash],
      );
      if (!user) throw new ConflictException('Konto z tym adresem już istnieje. Zaloguj się.');
      return user;
    });
  }

  async login(email: string, password: string): Promise<User> {
    const key = email.toLowerCase();
    const f = this.failures.get(key);
    if (f && f.count >= 5 && f.until > Date.now()) {
      throw new UnauthorizedException('Za dużo nieudanych prób. Spróbuj ponownie za minutę.');
    }
    const row = await this.db.one<User & { password_hash: string }>(
      `SELECT ${FIELDS}, u.password_hash FROM ${USERS} WHERE lower(u.email) = $1`,
      [key],
    );
    const ok = await checkPassword(password, row?.password_hash ?? (await this.dummy));
    if (!row || !ok) {
      if (this.failures.size > 1000) this.failures.clear();
      this.failures.set(key, { count: (f?.count ?? 0) + 1, until: Date.now() + 60_000 });
      throw new UnauthorizedException('Nieprawidłowy e-mail lub hasło.');
    }
    this.failures.delete(key);
    const { password_hash: _, ...user } = row;
    return user;
  }

  /** Same lockout as login, so a stolen session cannot guess the password. */
  async verifyPassword(userId: number, password: string): Promise<void> {
    const key = `user:${userId}`;
    const f = this.failures.get(key);
    if (f && f.count >= 5 && f.until > Date.now()) {
      throw new UnauthorizedException('Za dużo nieudanych prób. Spróbuj ponownie za minutę.');
    }
    const row = await this.db.one<{ password_hash: string }>(
      'SELECT password_hash FROM users WHERE id = $1',
      [userId],
    );
    if (!row || !(await checkPassword(password, row.password_hash))) {
      this.failures.set(key, { count: (f?.count ?? 0) + 1, until: Date.now() + 60_000 });
      throw new ForbiddenException('Nieprawidłowe hasło.');
    }
    this.failures.delete(key);
  }

  /** The household's name is the owner's to change. */
  async updateProfile(user: User, patch: { name?: string; household?: string }): Promise<User | undefined> {
    if (patch.household !== undefined && user.role !== 'owner') {
      throw new ForbiddenException('Nazwę domu zmienia jego właściciel.');
    }
    return this.db.tx(async (q) => {
      await q.query('UPDATE users SET name = coalesce($2, name) WHERE id = $1', [
        user.id,
        patch.name ?? null,
      ]);
      await q.query('UPDATE households SET name = coalesce($2, name) WHERE id = $1', [
        user.householdId,
        patch.household ?? null,
      ]);
      const [row] = await q.query<User>(`SELECT ${FIELDS} FROM ${USERS} WHERE u.id = $1`, [user.id]);
      return row;
    });
  }

  /** Ends every other session; the one in `keepToken` stays signed in. */
  async changePassword(userId: number, current: string, next: string, keepToken: string): Promise<void> {
    await this.verifyPassword(userId, current);
    const hash = await hashPassword(next);
    await this.db.tx(async (q) => {
      await q.query('UPDATE users SET password_hash = $2 WHERE id = $1', [userId, hash]);
      await q.query('DELETE FROM sessions WHERE user_id = $1 AND token_hash <> $2', [userId, sha(keepToken)]);
    });
  }

  /**
   * Own accounts and loans cascade from `users`; shared ones and the household's envelopes stay for
   * the others, whose transfers are matched again without the gone accounts. The last person takes the
   * household with them. An owner who leaves hands it over.
   */
  async deleteAccount(user: User, password: string): Promise<void> {
    await this.verifyPassword(user.id, password);
    await this.db.tx(async (q) => {
      await q.query('SELECT 1 FROM households WHERE id = $1 FOR UPDATE', [user.householdId]);
      await q.query('DELETE FROM users WHERE id = $1', [user.id]);
      const [next] = await q.query<{ id: number }>(
        `SELECT id FROM users WHERE household_id = $1
         ORDER BY array_position($2::text[], role), id LIMIT 1`,
        [user.householdId, ROLES],
      );
      if (!next) {
        await q.query('DELETE FROM households WHERE id = $1', [user.householdId]);
        return;
      }
      if (user.role === 'owner') await q.query(`UPDATE users SET role = 'owner' WHERE id = $1`, [next.id]);
      await detectTransfers(q, user.householdId, true);
    });
  }

  async openSession(userId: number): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    await this.db.query('DELETE FROM sessions WHERE expires_at < now()');
    await this.db.query(
      `INSERT INTO sessions (token_hash, user_id, expires_at) VALUES ($1, $2, now() + make_interval(days => $3))`,
      [sha(token), userId, SESSION_DAYS],
    );
    return token;
  }

  async closeSession(token: string): Promise<void> {
    await this.db.query('DELETE FROM sessions WHERE token_hash = $1', [sha(token)]);
  }

  userBySession(token: string): Promise<User | undefined> {
    return this.db.one<User>(
      `SELECT ${FIELDS} FROM sessions s JOIN ${USERS} ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > now()`,
      [sha(token)],
    );
  }

  userByApiToken(token: string): Promise<User | undefined> {
    return this.db.one<User>(
      `WITH t AS (UPDATE api_tokens SET last_used_at = now() WHERE token_hash = $1 RETURNING user_id)
       SELECT ${FIELDS} FROM t JOIN ${USERS} ON u.id = t.user_id`,
      [sha(token)],
    );
  }

  listTokens(userId: number) {
    return this.db.query(
      `SELECT id, name, created_at AS "createdAt", last_used_at AS "lastUsedAt"
       FROM api_tokens WHERE user_id = $1 ORDER BY id`,
      [userId],
    );
  }

  /** The plain token is returned once; only its hash is stored. */
  async createToken(userId: number, name: string): Promise<{ id: number; name: string; token: string }> {
    const token = `bilans_${randomBytes(32).toString('base64url')}`;
    const row = await this.db.one<{ id: number }>(
      'INSERT INTO api_tokens (user_id, name, token_hash) VALUES ($1, $2, $3) RETURNING id',
      [userId, name, sha(token)],
    );
    return { id: row!.id, name, token };
  }

  async deleteToken(userId: number, id: number): Promise<void> {
    await this.db.query('DELETE FROM api_tokens WHERE id = $1 AND user_id = $2', [id, userId]);
  }
}
