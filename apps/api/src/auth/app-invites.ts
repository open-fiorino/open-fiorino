import { randomBytes } from 'node:crypto';
import { ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { ADULTS, type Member } from '../common/access.js';
import { Db, type Queryable } from '../db/db.service.js';
import { problem } from '../i18n/texts.js';
import { INVITE_DAYS, sha } from './tokens.js';

/** Links of one person waiting at the same time. */
const WAITING = 20;
const OPEN = 'i.used_at IS NULL AND i.expires_at > now()';

/** What SIGNUP says: `first` (default) takes the first account only, `open` anyone, `closed` nobody. */
export const signupMode = () => process.env['SIGNUP'] || 'first';

/**
 * Invitations to the app: the invited person gets an account and a home of their own, and neither sees the other's
 * money. They are apart from those to a home, so a link of one kind never opens the other.
 */
@Injectable()
export class AppInvites {
  constructor(private readonly db: Db) {}

  /**
   * SQL: whether person `u` may invite to the app. With sign-up open every adult; with `first` only who made the
   * first account of the server, so a guest cannot let others in; with `closed` nobody.
   */
  private allowed(): string {
    const adult = `u.disabled_at IS NULL AND u.role IN (${ADULTS.map((r) => `'${r}'`).join(', ')})`;
    if (signupMode() === 'open') return adult;
    return signupMode() === 'first' ? `${adult} AND u.id = (SELECT min(id) FROM users)` : 'false';
  }

  async list(m: Pick<Member, 'id'>) {
    const [may, invites] = await Promise.all([
      this.db.one(`SELECT 1 FROM users u WHERE u.id = $1 AND ${this.allowed()}`, [m.id]),
      this.db.query<{ id: number; createdAt: Date; expiresAt: Date }>(
        `SELECT i.id, i.created_at AS "createdAt", i.expires_at AS "expiresAt" FROM app_invites i
         WHERE i.created_by = $1 AND ${OPEN} ORDER BY i.id`,
        [m.id],
      ),
    ]);
    return { allowed: !!may, invites };
  }

  /** The plain token is returned once, inside the link; only its hash is stored. */
  async create(m: Pick<Member, 'id'>): Promise<{ id: number; token: string; expiresAt: Date }> {
    const { allowed, invites } = await this.list(m);
    if (!allowed) throw new ForbiddenException(problem('auth.signupClosed'));
    if (invites.length >= WAITING) throw new ConflictException(problem('auth.tooManyInvites'));
    const token = randomBytes(24).toString('base64url');
    const row = await this.db.first<{ id: number; expiresAt: Date }>(
      `INSERT INTO app_invites (token_hash, created_by, expires_at) VALUES ($1, $2, now() + $3 * interval '1 day')
       RETURNING id, expires_at AS "expiresAt"`,
      [sha(token), m.id, INVITE_DAYS],
    );
    return { ...row, token };
  }

  async revoke(m: Pick<Member, 'id'>, id: number): Promise<void> {
    const [gone] = await this.db.query(
      `DELETE FROM app_invites i WHERE i.id = $1 AND i.created_by = $2 AND ${OPEN} RETURNING id`,
      [id, m.id],
    );
    if (!gone) throw new NotFoundException(problem('household.noInvite'));
  }

  /** Who sent an invitation that still works; undefined for one unknown, used, taken back or expired. */
  async from(token: string): Promise<number | undefined> {
    const row = await this.db.one<{ id: number }>(
      `SELECT u.id FROM app_invites i JOIN users u ON u.id = i.created_by
       WHERE i.token_hash = $1 AND ${OPEN} AND ${this.allowed()}`,
      [sha(token)],
    );
    return row?.id;
  }

  /** Marks it as used, inside the transaction that makes the account; false when it no longer works. */
  async use(q: Queryable, token: string, userId: number): Promise<boolean> {
    const [used] = await q.query(
      `UPDATE app_invites i SET used_at = now(), used_by = $2 FROM users u
       WHERE i.token_hash = $1 AND u.id = i.created_by AND ${OPEN} AND ${this.allowed()} RETURNING i.id`,
      [sha(token), userId],
    );
    return !!used;
  }
}
