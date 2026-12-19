import { createHash, randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import { detectTransfers } from '../bank/transfers.js';
import { lookOnly, type Member, type Role, type Whose } from '../common/access.js';
import { Db } from '../db/db.service.js';
import { type MemberRow, onLeave } from '../household/engine.js';
import { deviceName } from './device.js';
import { matchStep, newSecret, normalizeCode, otpauthUri, recoveryCodes } from './totp.js';

const kdf = promisify(scrypt) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;
export const sha = (s: string) => createHash('sha256').update(s).digest('hex');

export const SESSION_DAYS = 30;
export const INVITE_DAYS = 7;

/** What the link of an invitation shows before the new person sets a password. */
export interface Invitation {
  household: string;
  email: string;
  role: Role;
}

const parseWhose = (w: string | null): Whose => (w === null || w === 'shared' ? w : Number(w));

export const TOKEN_SCOPES = ['read', 'write'] as const;
export type TokenScope = (typeof TOKEN_SCOPES)[number];

export interface User extends Member {
  email: string;
  name: string;
  household: string;
  twoFactor: boolean;
  /** Set when the request came with an API token. */
  tokenScope?: TokenScope;
}

export interface Session {
  id: number;
  device: string;
  createdAt: string;
  current: boolean;
}

const LOCKED = 'Za dużo nieudanych prób. Spróbuj ponownie za minutę.';

const FIELDS =
  'u.id, u.email, u.name, h.name AS household, u.household_id AS "householdId", u.role, u.totp_secret IS NOT NULL AS "twoFactor"';
const USERS = 'users u JOIN households h ON h.id = u.household_id AND u.disabled_at IS NULL';
const OPEN_INVITE = 'i.used_at IS NULL AND i.revoked_at IS NULL AND i.expires_at > now()';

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

  /** With two-step sign-in on, a right password without a code gives `twoFactor` and no user. */
  async login(email: string, password: string, code?: string): Promise<User | { twoFactor: true }> {
    const key = email.toLowerCase();
    const f = this.failures.get(key);
    if (f && f.count >= 5 && f.until > Date.now()) throw new UnauthorizedException(LOCKED);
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
    if (!user.twoFactor) return user;
    if (!code) return { twoFactor: true };
    await this.checkCode(user.id, code, UnauthorizedException);
    return user;
  }

  /**
   * A code from the app or a recovery code, each good once. Five wrong codes in a row wait a minute,
   * like passwords.
   */
  private async checkCode(
    userId: number,
    code: string,
    Fail: typeof UnauthorizedException | typeof ForbiddenException,
  ): Promise<void> {
    const key = `code:${userId}`;
    const f = this.failures.get(key);
    if (f && f.count >= 5 && f.until > Date.now()) throw new Fail(LOCKED);
    if (!(await this.useCode(userId, code))) {
      if (this.failures.size > 1000) this.failures.clear();
      this.failures.set(key, { count: (f?.count ?? 0) + 1, until: Date.now() + 60_000 });
      throw new Fail('Nieprawidłowy kod. Wpisz kod, który aplikacja pokazuje teraz, albo kod zapasowy.');
    }
    this.failures.delete(key);
  }

  private async useCode(userId: number, code: string): Promise<boolean> {
    const row = await this.db.one<{ secret: string; last: string | null }>(
      'SELECT totp_secret AS secret, totp_last_step AS last FROM users WHERE id = $1',
      [userId],
    );
    if (!row?.secret) return false;
    const step = matchStep(row.secret, code.trim(), Date.now(), row.last === null ? null : Number(row.last));
    if (step !== null) {
      // The condition again in SQL, so two requests with the same code cannot both pass.
      return !!(await this.db.one(
        `UPDATE users SET totp_last_step = $2 WHERE id = $1 AND coalesce(totp_last_step, -1) < $2 RETURNING 1`,
        [userId, step],
      ));
    }
    return !!(await this.db.one(
      'DELETE FROM recovery_codes WHERE user_id = $1 AND code_hash = $2 RETURNING 1',
      [userId, sha(normalizeCode(code))],
    ));
  }

  /** A new secret waits until a code from the app confirms it; it is only ever shown here. */
  async startTwoFactor(user: User): Promise<{ secret: string; uri: string }> {
    if (user.twoFactor) throw new ConflictException('Dwuetapowe logowanie jest już włączone.');
    const secret = newSecret();
    await this.db.query('UPDATE users SET totp_pending_secret = $2 WHERE id = $1', [user.id, secret]);
    return { secret, uri: otpauthUri(secret, user.email) };
  }

  /** The recovery codes are returned once; only their hashes stay. */
  async enableTwoFactor(userId: number, code: string): Promise<{ recoveryCodes: string[] }> {
    const key = `code:${userId}`;
    const f = this.failures.get(key);
    if (f && f.count >= 5 && f.until > Date.now()) throw new ForbiddenException(LOCKED);
    const row = await this.db.one<{ pending: string | null; enabled: boolean }>(
      'SELECT totp_pending_secret AS pending, totp_secret IS NOT NULL AS enabled FROM users WHERE id = $1',
      [userId],
    );
    if (row?.enabled) throw new ConflictException('Dwuetapowe logowanie jest już włączone.');
    if (!row?.pending) throw new ConflictException('Zacznij od nowa: kliknij „Włącz” i zeskanuj kod QR.');
    const step = matchStep(row.pending, code.trim(), Date.now(), null);
    if (step === null) {
      this.failures.set(key, { count: (f?.count ?? 0) + 1, until: Date.now() + 60_000 });
      throw new ForbiddenException(
        'Nieprawidłowy kod. Sprawdź, czy zegar telefonu jest ustawiony, i wpisz nowy kod.',
      );
    }
    this.failures.delete(key);
    const codes = recoveryCodes();
    await this.db.tx(async (q) => {
      await q.query(
        `UPDATE users SET totp_secret = totp_pending_secret, totp_pending_secret = NULL, totp_last_step = $2
         WHERE id = $1`,
        [userId, step],
      );
      await q.query('DELETE FROM recovery_codes WHERE user_id = $1', [userId]);
      await q.query('INSERT INTO recovery_codes (user_id, code_hash) SELECT $1, unnest($2::text[])', [
        userId,
        codes.map((c) => sha(normalizeCode(c))),
      ]);
    });
    return { recoveryCodes: codes };
  }

  async disableTwoFactor(userId: number, password: string, code: string): Promise<void> {
    await this.verifyPassword(userId, password);
    await this.checkCode(userId, code, ForbiddenException);
    await this.db.tx(async (q) => {
      await q.query(
        `UPDATE users SET totp_secret = NULL, totp_pending_secret = NULL, totp_last_step = NULL WHERE id = $1`,
        [userId],
      );
      await q.query('DELETE FROM recovery_codes WHERE user_id = $1', [userId]);
    });
  }

  async changeEmail(userId: number, password: string, email: string): Promise<User | undefined> {
    await this.verifyPassword(userId, password);
    const taken = await this.db.one('SELECT 1 FROM users WHERE lower(email) = lower($1) AND id <> $2', [
      email,
      userId,
    ]);
    if (taken) throw new ConflictException('Ten adres ma już inne konto. Podaj inny.');
    await this.db.query('UPDATE users SET email = $2 WHERE id = $1', [userId, email]);
    return this.db.one<User>(`SELECT ${FIELDS} FROM ${USERS} WHERE u.id = $1`, [userId]);
  }

  /** Same lockout as login, so a stolen session cannot guess the password. */
  async verifyPassword(userId: number, password: string): Promise<void> {
    const key = `user:${userId}`;
    const f = this.failures.get(key);
    if (f && f.count >= 5 && f.until > Date.now()) throw new UnauthorizedException(LOCKED);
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
   * household with them. An owner who leaves hands it to a `successor` with access.
   */
  async deleteAccount(user: User, password: string, successor?: number): Promise<void> {
    await this.verifyPassword(user.id, password);
    await this.db.tx(async (q) => {
      await q.query('SELECT 1 FROM households WHERE id = $1 FOR UPDATE', [user.householdId]);
      const members = await q.query<MemberRow>(
        'SELECT id, role, disabled_at IS NOT NULL AS disabled FROM users WHERE household_id = $1',
        [user.householdId],
      );
      const next = onLeave(members, user.id, successor);
      if ('error' in next)
        throw new BadRequestException({ message: next.error, fields: { successor: next.error } });
      if ('owner' in next) await q.query(`UPDATE users SET role = 'owner' WHERE id = $1`, [next.owner]);
      await q.query('DELETE FROM users WHERE id = $1', [user.id]);
      if ('household' in next && next.household === 'goes') {
        await q.query('DELETE FROM households WHERE id = $1', [user.householdId]);
        return;
      }
      await detectTransfers(q, user.householdId, true);
    });
  }

  async openSession(userId: number, userAgent?: string): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    await this.db.query('DELETE FROM sessions WHERE expires_at < now()');
    await this.db.query(
      `INSERT INTO sessions (token_hash, user_id, expires_at, user_agent)
       VALUES ($1, $2, now() + make_interval(days => $3), $4)`,
      [sha(token), userId, SESSION_DAYS, userAgent?.slice(0, 300) ?? null],
    );
    return token;
  }

  async listSessions(userId: number, currentToken: string): Promise<Session[]> {
    const rows = await this.db.query<{ id: string; ua: string | null; createdAt: string; current: boolean }>(
      `SELECT id, user_agent AS ua, created_at AS "createdAt", token_hash = $2 AS current
       FROM sessions WHERE user_id = $1 AND expires_at > now() ORDER BY current DESC, created_at DESC`,
      [userId, sha(currentToken)],
    );
    return rows.map((r) => ({
      id: Number(r.id),
      device: deviceName(r.ua),
      createdAt: r.createdAt,
      current: r.current,
    }));
  }

  /** True when the session closed was the one asking. */
  async closeSessionById(userId: number, id: number, currentToken: string): Promise<boolean> {
    const row = await this.db.one<{ current: boolean }>(
      'DELETE FROM sessions WHERE id = $1 AND user_id = $2 RETURNING token_hash = $3 AS current',
      [id, userId, sha(currentToken)],
    );
    return !!row?.current;
  }

  async closeAllSessions(userId: number): Promise<void> {
    await this.db.query('DELETE FROM sessions WHERE user_id = $1', [userId]);
  }

  async closeSession(token: string): Promise<void> {
    await this.db.query('DELETE FROM sessions WHERE token_hash = $1', [sha(token)]);
  }

  async userBySession(token: string): Promise<User | undefined> {
    const row = await this.db.one<User & { whose: string | null }>(
      `SELECT ${FIELDS}, s.whose FROM sessions s JOIN ${USERS} ON u.id = s.user_id
       WHERE s.token_hash = $1 AND s.expires_at > now()`,
      [sha(token)],
    );
    return row && { ...row, whose: parseWhose(row.whose) };
  }

  /** "Whose money" belongs to this device only, so another device keeps its own choice. */
  async setWhose(token: string, whose: Whose): Promise<void> {
    await this.db.query('UPDATE sessions SET whose = $2 WHERE token_hash = $1', [
      sha(token),
      whose === null ? null : String(whose),
    ]);
  }

  /** An invitation still open: not used, not taken back and not expired. Anything else is unknown. */
  async invitation(token: string): Promise<Invitation> {
    const row = await this.db.one<Invitation>(
      `SELECT h.name AS household, i.email, i.role FROM invites i JOIN households h ON h.id = i.household_id
       WHERE i.token_hash = $1 AND ${OPEN_INVITE}`,
      [sha(token)],
    );
    if (!row) throw new NotFoundException('To zaproszenie wygasło albo zostało już użyte. Poproś o nowe.');
    return row;
  }

  /**
   * Makes the invited person's account in the household; works with sign-up closed. The link works once:
   * the row is locked and marked as used in the same transaction.
   */
  async join(token: string, password: string, name: string): Promise<User> {
    const hash = await hashPassword(password);
    return this.db.tx(async (q) => {
      const [invite] = await q.query<{ id: number; householdId: number; email: string; role: Role }>(
        `SELECT i.id, i.household_id AS "householdId", i.email, i.role FROM invites i
         WHERE i.token_hash = $1 AND ${OPEN_INVITE} FOR UPDATE`,
        [sha(token)],
      );
      if (!invite)
        throw new NotFoundException('To zaproszenie wygasło albo zostało już użyte. Poproś o nowe.');
      const [created] = await q.query<{ id: number }>(
        `INSERT INTO users (email, name, password_hash, household_id, role) VALUES ($1, $2, $3, $4, $5)
         ON CONFLICT DO NOTHING RETURNING id`,
        [invite.email, name, hash, invite.householdId, invite.role],
      );
      if (!created) throw new ConflictException('Konto z tym adresem już istnieje. Zaloguj się.');
      await q.query('UPDATE invites SET used_at = now(), used_by = $2 WHERE id = $1', [
        invite.id,
        created.id,
      ]);
      const [user] = await q.query<User>(`SELECT ${FIELDS} FROM ${USERS} WHERE u.id = $1`, [created.id]);
      return user;
    });
  }

  /** A read-only token acts with a role that only looks, so no service lets it write. */
  async userByApiToken(token: string): Promise<User | undefined> {
    const user = await this.db.one<User & { tokenScope: TokenScope }>(
      `WITH t AS (UPDATE api_tokens SET last_used_at = now() WHERE token_hash = $1 RETURNING user_id, scope)
       SELECT ${FIELDS}, t.scope AS "tokenScope" FROM t JOIN ${USERS} ON u.id = t.user_id`,
      [sha(token)],
    );
    return user && (user.tokenScope === 'read' ? { ...user, role: lookOnly(user.role) } : user);
  }

  listTokens(userId: number) {
    return this.db.query(
      `SELECT id, name, scope, created_at AS "createdAt", last_used_at AS "lastUsedAt"
       FROM api_tokens WHERE user_id = $1 ORDER BY id`,
      [userId],
    );
  }

  /** The plain token is returned once; only its hash is stored. */
  async createToken(userId: number, name: string, scope: TokenScope) {
    const token = `bilans_${randomBytes(32).toString('base64url')}`;
    const row = await this.db.one<{ id: number }>(
      'INSERT INTO api_tokens (user_id, name, token_hash, scope) VALUES ($1, $2, $3, $4) RETURNING id',
      [userId, name, sha(token), scope],
    );
    return { id: row!.id, name, scope, token };
  }

  async deleteToken(userId: number, id: number): Promise<void> {
    await this.db.query('DELETE FROM api_tokens WHERE id = $1 AND user_id = $2', [id, userId]);
  }
}
