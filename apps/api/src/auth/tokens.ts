import { createHash } from 'node:crypto';

/** What is stored of a secret that opens something by itself: a session, a link, a token. */
export const sha = (s: string) => createHash('sha256').update(s).digest('hex');

/** Days an invitation works. */
export const INVITE_DAYS = 7;
