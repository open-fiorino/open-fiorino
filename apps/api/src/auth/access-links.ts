import { randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { publicUrl } from '../common/public-url.js';
import { Db, type Queryable } from '../db/db.service.js';
import { sha } from './tokens.js';

/** How long a link works. */
export const LINK_HOURS = 1;
const OPEN = 'l.expires_at > now() AND u.id = l.user_id AND u.disabled_at IS NULL';

export interface LinkOwner {
  id: number;
  email: string;
  name: string;
  twoFactor: boolean;
  /** False for an account just added. */
  hasPassword: boolean;
}

/**
 * One-time links that let a person in to set a password. The administrator of the server makes them from the command
 * line and sends them as they like; the database holds only the hash.
 */
@Injectable()
export class AccessLinks {
  constructor(private readonly db: Db) {}

  /** The earlier link of the person stops working. */
  async make(userId: number): Promise<{ url: string; expiresAt: Date }> {
    const token = randomBytes(24).toString('base64url');
    const { expiresAt } = await this.db.first<{ expiresAt: Date }>(
      `INSERT INTO access_links (user_id, token_hash, expires_at) VALUES ($1, $2, now() + make_interval(hours => $3))
       ON CONFLICT (user_id) DO UPDATE SET token_hash = excluded.token_hash, expires_at = excluded.expires_at
       RETURNING expires_at AS "expiresAt"`,
      [userId, sha(token), LINK_HOURS],
    );
    return { url: `${publicUrl()}/access/${token}`, expiresAt };
  }

  /** Whose link it is, without using it: a messenger that opens a link to preview it does no harm. */
  owner(token: string): Promise<LinkOwner | undefined> {
    return this.db.one<LinkOwner>(
      `SELECT u.id, u.email, u.name, u.totp_secret IS NOT NULL AS "twoFactor", u.password_hash IS NOT NULL AS "hasPassword"
       FROM access_links l JOIN users u ON ${OPEN} WHERE l.token_hash = $1`,
      [sha(token)],
    );
  }

  /** Takes the link in the transaction that sets the password; of two at once only one gets it. */
  async use(q: Queryable, token: string): Promise<boolean> {
    const gone = await q.query(
      `DELETE FROM access_links l USING users u WHERE l.token_hash = $1 AND ${OPEN} RETURNING l.user_id`,
      [sha(token)],
    );
    return gone.length === 1;
  }
}
