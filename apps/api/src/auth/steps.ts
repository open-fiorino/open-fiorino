import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';
import { Injectable } from '@nestjs/common';
import { Db } from '../db/db.service.js';
import { sha } from './tokens.js';

/** What a step was started for; it ends nothing else. */
export type Purpose =
  | 'passkey:add'
  | 'passkey:new'
  | 'passkey:sign-in'
  | 'passkey:confirm'
  | 'oidc'
  | 'oidc:code'
  | 'oidc:new'
  | 'bank';

const keyOf = (token: string) => createHash('sha256').update(`step ${token}`).digest();

/** The key is used once, so the first bytes may stay the same. */
function seal(token: string, data: object): string {
  const cipher = createCipheriv('aes-256-gcm', keyOf(token), Buffer.alloc(12));
  const text = Buffer.concat([cipher.update(JSON.stringify(data), 'utf8'), cipher.final()]);
  return Buffer.concat([cipher.getAuthTag(), text]).toString('base64');
}

function open<T>(token: string, sealed: string): T {
  const all = Buffer.from(sealed, 'base64');
  const cipher = createDecipheriv('aes-256-gcm', keyOf(token), Buffer.alloc(12));
  cipher.setAuthTag(all.subarray(0, 16));
  return JSON.parse(Buffer.concat([cipher.update(all.subarray(16)), cipher.final()]).toString('utf8')) as T;
}

/**
 * What the server remembers between two steps of one signing in, or of a consent at a bank. The browser that started keeps a random value in a
 * cookie; the step works once, for a few minutes, for the same purpose and the same person. What is remembered may hold
 * the link of an invitation, so the database has it sealed with that value, of which it knows only the hash.
 */
@Injectable()
export class Steps {
  constructor(private readonly db: Db) {}

  async start(purpose: Purpose, minutes: number, data: object, userId?: number): Promise<string> {
    const token = randomBytes(32).toString('base64url');
    await this.db.query('DELETE FROM sign_in_steps WHERE expires_at < now()');
    await this.db.query(
      `INSERT INTO sign_in_steps (token_hash, purpose, user_id, data, expires_at)
       VALUES ($1, $2, $3, $4, now() + make_interval(mins => $5))`,
      [sha(token), purpose, userId ?? null, JSON.stringify(seal(token, data)), minutes],
    );
    return token;
  }

  /** What was remembered, still there afterwards: for a step that may be tried a few times. */
  async look<T>(token: string | undefined, purpose: Purpose): Promise<T | undefined> {
    if (!token) return undefined;
    const row = await this.db.one<{ data: string }>(
      'SELECT data FROM sign_in_steps WHERE token_hash = $1 AND purpose = $2 AND expires_at > now()',
      [sha(token), purpose],
    );
    return row && open<T>(token, row.data);
  }

  /** Gives what was remembered and forgets it, so of two answers at once one finds nothing. */
  async take<T>(token: string | undefined, purpose: Purpose, userId?: number): Promise<T | undefined> {
    if (!token) return undefined;
    const row = await this.db.one<{ data: string }>(
      `DELETE FROM sign_in_steps WHERE token_hash = $1 AND purpose = $2 AND user_id IS NOT DISTINCT FROM $3
         AND expires_at > now() RETURNING data`,
      [sha(token), purpose, userId ?? null],
    );
    return row && open<T>(token, row.data);
  }
}
