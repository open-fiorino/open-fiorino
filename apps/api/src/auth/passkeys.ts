import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type {
  AuthenticationResponseJSON,
  AuthenticatorTransport,
  RegistrationResponseJSON,
} from '@simplewebauthn/server';
import { publicUrl } from '../common/public-url.js';
import { Db } from '../db/db.service.js';
import { problem } from '../i18n/texts.js';
import { Attempts } from './attempts.js';
import { AuthService, takeOr429, type User } from './auth.service.js';
import { deviceName } from './device.js';
import { note } from './journal.js';
import { Steps } from './steps.js';
import { Ways } from './ways.js';

/** How long a challenge waits for the person to touch the device. */
export const CHALLENGE_MINUTES = 5;

export interface Passkey {
  id: number;
  name: string;
  createdAt: Date;
  usedAt: Date | null;
}

interface Stored {
  id: number;
  userId: number;
  keyId: string;
  publicKey: Buffer;
  signCount: number;
  transports: AuthenticatorTransport[];
}

/** Loaded with the first passkey, so a server without them does not keep it in memory. */
const library = () => import('@simplewebauthn/server');

/** Where passkeys of this server work: they belong to one host, and answers come from one address. */
const site = () => {
  const url = new URL(publicUrl());
  return { origin: url.origin, host: url.hostname };
};

/**
 * Signing in with a finger, a face or a PIN of a device. The device always checks the person, so a passkey stands for
 * both steps and no code follows. Every refusal looks the same: it does not tell whether a key is known here.
 */
@Injectable()
export class Passkeys {
  /** Challenges one address may ask for; each is a row in the database. */
  private readonly starts = new Attempts(100, 5 * 60_000);

  constructor(
    private readonly db: Db,
    private readonly steps: Steps,
    private readonly ways: Ways,
    private readonly auth: AuthService,
  ) {}

  /** Only those that work under the present address. */
  list(userId: number): Promise<Passkey[]> {
    return this.db.query<Passkey>(
      `SELECT id, name, created_at AS "createdAt", used_at AS "usedAt" FROM passkeys
       WHERE user_id = $1 AND host = $2 ORDER BY id`,
      [userId, site().host],
    );
  }

  private stored(where: string, value: unknown): Promise<Stored[]> {
    return this.db.query<Stored>(
      `SELECT id, user_id AS "userId", key_id AS "keyId", public_key AS "publicKey", sign_count AS "signCount",
              transports FROM passkeys WHERE ${where} = $1 AND host = $2`,
      [value, site().host],
    );
  }

  async startAdding(user: User) {
    const { generateRegistrationOptions } = await library();
    const have = await this.stored('user_id', user.id);
    const options = await generateRegistrationOptions({
      rpName: 'Bilans',
      rpID: site().host,
      userName: user.email,
      userDisplayName: user.name,
      attestationType: 'none',
      timeout: CHALLENGE_MINUTES * 60_000,
      excludeCredentials: have.map((k) => ({ id: k.keyId, transports: k.transports })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
    const { challenge } = options;
    return {
      options,
      step: await this.steps.start('passkey:add', CHALLENGE_MINUTES, { challenge }, user.id),
    };
  }

  /** The first name says where it was made; the person may change it. */
  async add(user: User, step: string | undefined, response: RegistrationResponseJSON, userAgent?: string) {
    const { verifyRegistrationResponse } = await library();
    const { origin, host } = site();
    const started = await this.steps.take<{ challenge: string }>(step, 'passkey:add', user.id);
    const checked =
      started &&
      (await verifyRegistrationResponse({
        response,
        expectedChallenge: started.challenge,
        expectedOrigin: origin,
        expectedRPID: host,
        requireUserVerification: true,
      }).catch(() => undefined));
    if (!checked?.verified) {
      note('passkey refused while adding', user.id);
      throw new ForbiddenException(problem('auth.passkeyRefused'));
    }
    const { credential } = checked.registrationInfo;
    const row = await this.db.one<Passkey>(
      `INSERT INTO passkeys (user_id, key_id, public_key, sign_count, transports, host, name)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING
       RETURNING id, name, created_at AS "createdAt", used_at AS "usedAt"`,
      [
        user.id,
        credential.id,
        Buffer.from(credential.publicKey),
        credential.counter,
        credential.transports ?? [],
        host,
        deviceName(userAgent),
      ],
    );
    if (!row) throw new ConflictException(problem('auth.passkeyKnown'));
    note(`passkey ${row.id} added`, user.id);
    return row;
  }

  async rename(userId: number, id: number, name: string): Promise<void> {
    const row = await this.db.one(
      'UPDATE passkeys SET name = $3 WHERE id = $1 AND user_id = $2 RETURNING 1',
      [id, userId, name],
    );
    if (!row) throw new NotFoundException(problem('auth.noPasskey'));
  }

  async remove(userId: number, id: number): Promise<void> {
    await this.ways.remove(userId, async (q) => {
      const [gone] = await q.query('DELETE FROM passkeys WHERE id = $1 AND user_id = $2 RETURNING id', [
        id,
        userId,
      ]);
      if (!gone) throw new NotFoundException(problem('auth.noPasskey'));
    });
    note(`passkey ${id} removed`, userId);
  }

  /** Signing in asks for no e-mail: the browser shows the keys it has for this address. */
  async startSigningIn(client: string) {
    takeOr429(this.starts, client);
    return this.ask('passkey:sign-in');
  }

  async signIn(
    step: string | undefined,
    response: AuthenticationResponseJSON,
    client: string,
  ): Promise<User> {
    this.auth.countTry(client);
    const userId = await this.check('passkey:sign-in', step, response);
    const user = userId && (await this.auth.person(userId));
    if (!user) {
      note('sign-in failed: passkey refused', userId);
      throw new UnauthorizedException(problem('auth.passkeyRefused'));
    }
    this.auth.forgetTry(client);
    note('signed in with a passkey', user.id);
    return user;
  }

  startConfirming(userId: number) {
    return this.ask('passkey:confirm', userId);
  }

  async confirm(
    userId: number,
    session: string,
    step: string | undefined,
    response: AuthenticationResponseJSON,
    client: string,
  ): Promise<void> {
    this.auth.countTry(client);
    if (!(await this.check('passkey:confirm', step, response, userId))) {
      note('passkey refused inside a session', userId);
      throw new ForbiddenException(problem('auth.passkeyRefused'));
    }
    this.auth.forgetTry(client);
    await this.auth.confirmed(userId, session);
  }

  private async ask(purpose: 'passkey:sign-in' | 'passkey:confirm', userId?: number) {
    const { generateAuthenticationOptions } = await library();
    const options = await generateAuthenticationOptions({
      rpID: site().host,
      userVerification: 'required',
      timeout: CHALLENGE_MINUTES * 60_000,
      allowCredentials:
        userId === undefined
          ? []
          : (await this.stored('user_id', userId)).map((k) => ({ id: k.keyId, transports: k.transports })),
    });
    const { challenge } = options;
    return { options, step: await this.steps.start(purpose, CHALLENGE_MINUTES, { challenge }, userId) };
  }

  /** Whose key answered the challenge; undefined for any reason to refuse. */
  private async check(
    purpose: 'passkey:sign-in' | 'passkey:confirm',
    step: string | undefined,
    response: AuthenticationResponseJSON,
    userId?: number,
  ): Promise<number | undefined> {
    const { verifyAuthenticationResponse } = await library();
    const { origin, host } = site();
    const started = await this.steps.take<{ challenge: string }>(step, purpose, userId);
    const [key] = await this.stored('key_id', response.id);
    if (!started || !key || (userId !== undefined && key.userId !== userId)) return undefined;
    // It also refuses a counter that goes back, the sign of a copied key.
    const checked = await verifyAuthenticationResponse({
      response,
      expectedChallenge: started.challenge,
      expectedOrigin: origin,
      expectedRPID: host,
      requireUserVerification: true,
      credential: {
        id: key.keyId,
        publicKey: new Uint8Array(key.publicKey),
        counter: key.signCount,
        transports: key.transports,
      },
    }).catch(() => undefined);
    if (!checked?.verified) return undefined;
    await this.db.query('UPDATE passkeys SET sign_count = $2, used_at = now() WHERE id = $1', [
      key.id,
      checked.authenticationInfo.newCounter,
    ]);
    return key.userId;
  }
}
