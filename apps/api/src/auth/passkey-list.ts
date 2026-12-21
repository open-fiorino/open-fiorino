import { publicUrl } from '../common/public-url.js';
import type { Queryable } from '../db/db.service.js';

export interface Passkey {
  id: number;
  name: string;
  createdAt: Date;
  usedAt: Date | null;
}

/** Where passkeys of this server work: they belong to one host, and answers come from one address. */
export const site = () => {
  const url = new URL(publicUrl());
  return { origin: url.origin, host: url.hostname };
};

/** Passkeys of a person, only those that work under the present address. */
export const passkeysOf = (q: Queryable, userId: number) =>
  q.query<Passkey>(
    `SELECT id, name, created_at AS "createdAt", used_at AS "usedAt" FROM passkeys
     WHERE user_id = $1 AND host = $2 ORDER BY id`,
    [userId, site().host],
  );
