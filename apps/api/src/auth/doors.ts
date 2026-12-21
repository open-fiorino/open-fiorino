import { z } from 'zod';
import type { Queryable } from '../db/db.service.js';
import { tr } from '../i18n/texts.js';

const email = z.email(tr('auth.validEmail')).max(200);
const name = z.string().trim().min(1, tr('auth.giveFirstName')).max(60);
const token = z.string().min(1).max(200);

/** The ways into the app for somebody who cannot sign in yet, without what they will sign in with. */
export const DOORS = {
  /** A new account with a home of its own; `invite` is from the link of an invitation to the app. */
  register: z.object({ email, name, invite: token.optional() }),
  /** An invitation to a home; the e-mail is the one it was sent to. */
  join: z.object({ token, name }),
  /** A one-time link from the administrator of the server. `remove`: passkeys the person has lost. */
  access: z.object({
    token,
    code: z.string().trim().max(20).optional(),
    remove: z.array(z.number().int().positive()).max(100).optional(),
  }),
};

export const Door = z.discriminatedUnion('kind', [
  DOORS.register.extend({ kind: z.literal('register') }),
  DOORS.join.extend({ kind: z.literal('join') }),
  DOORS.access.extend({ kind: z.literal('access') }),
]);
export type Door = z.infer<typeof Door>;

/** The same doors before the person says who they are: a provider tells the name and the e-mail first. */
export const Entrance = z.discriminatedUnion('kind', [
  DOORS.register.pick({ invite: true }).extend({ kind: z.literal('register') }),
  DOORS.join.pick({ token: true }).extend({ kind: z.literal('join') }),
  DOORS.access.extend({ kind: z.literal('access') }),
]);
export type Entrance = z.infer<typeof Entrance>;

/** What the person will sign in with, written in the same transaction as the account or the use of the link. */
export interface FirstWay {
  name: string;
  /** Refuses one that is too easy, knowing the e-mail and the name. */
  fits?: (own: string[]) => void;
  ready: () => Promise<(q: Queryable, userId: number) => Promise<unknown>>;
}
