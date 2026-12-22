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
  WebAuthnCredential,
} from '@simplewebauthn/server';
import { Db, type Queryable } from '../db/db.service.js';
import { problem } from '../i18n/texts.js';
import { Attempts } from './attempts.js';
import { AuthService, takeOr429, type User } from './auth.service.js';
import { deviceName } from './device.js';
import type { Door } from './doors.js';
import { note } from './journal.js';
import { type Passkey, passkeysOf, site } from './passkey-list.js';
import { Steps } from './steps.js';
import { sha } from './tokens.js';
import { Ways } from './ways.js';

/** How long a challenge waits for the person to touch the device. */
export const CHALLENGE_MINUTES = 5;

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

  list(userId: number): Promise<Passkey[]> {
    return passkeysOf(this.db, userId);
  }

  private stored(where: string, value: unknown): Promise<Stored[]> {
    return this.db.query<Stored>(
      `SELECT id, user_id AS "userId", key_id AS "keyId", public_key AS "publicKey", sign_count AS "signCount",
              transports FROM passkeys WHERE ${where} = $1 AND host = $2`,
      [value, site().host],
    );
  }

  /** Asks the device for a key; `have`: those it should not make again. */
  private async askForNew(who: { email: string; name: string }, have: Stored[]) {
    const { generateRegistrationOptions } = await library();
    return generateRegistrationOptions({
      rpName: 'OpenFiorino',
      rpID: site().host,
      userName: who.email,
      userDisplayName: who.name,
      attestationType: 'none',
      timeout: CHALLENGE_MINUTES * 60_000,
      excludeCredentials: have.map((k) => ({ id: k.keyId, transports: k.transports })),
      authenticatorSelection: { residentKey: 'required', userVerification: 'required' },
    });
  }

  /** The new key when the device answered well; undefined for any reason to refuse. */
  private async made(challenge: string | undefined, response: RegistrationResponseJSON) {
    if (!challenge) return undefined;
    const { verifyRegistrationResponse } = await library();
    const { origin, host } = site();
    const checked = await verifyRegistrationResponse({
      response,
      expectedChallenge: challenge,
      expectedOrigin: origin,
      expectedRPID: host,
      requireUserVerification: true,
    }).catch(() => undefined);
    return checked?.verified ? checked.registrationInfo.credential : undefined;
  }

  /** The first name says where it was made; the person may change it. */
  private async keep(q: Queryable, userId: number, key: WebAuthnCredential, userAgent?: string) {
    const [row] = await q.query<Passkey>(
      `INSERT INTO passkeys (user_id, key_id, public_key, sign_count, transports, host, name)
       VALUES ($1, $2, $3, $4, $5, $6, $7) ON CONFLICT DO NOTHING
       RETURNING id, name, created_at AS "createdAt", used_at AS "usedAt"`,
      [
        userId,
        key.id,
        Buffer.from(key.publicKey),
        key.counter,
        key.transports ?? [],
        site().host,
        deviceName(userAgent),
      ],
    );
    if (!row) throw new ConflictException(problem('auth.passkeyKnown'));
    note(`passkey ${row.id} added`, userId);
    return row;
  }

  async startAdding(user: User) {
    const options = await this.askForNew(user, await this.stored('user_id', user.id));
    const { challenge } = options;
    return {
      options,
      step: await this.steps.start('passkey:add', CHALLENGE_MINUTES, { challenge }, user.id),
    };
  }

  async add(user: User, step: string | undefined, response: RegistrationResponseJSON, userAgent?: string) {
    const started = await this.steps.take<{ challenge: string }>(step, 'passkey:add', user.id);
    const key = await this.made(started?.challenge, response);
    if (!key) {
      note('passkey refused while adding', user.id);
      throw new ForbiddenException(problem('auth.passkeyRefused'));
    }
    return this.keep(this.db, user.id, key, userAgent);
  }

  /** Somebody without a way in yet: everything is checked before the device makes a key, and nothing is used up. */
  async startComingIn(door: Door, client: string) {
    takeOr429(this.starts, client);
    const who = await this.auth.lookThrough(door, client);
    const options = await this.askForNew(
      who,
      who.id === undefined ? [] : await this.stored('user_id', who.id),
    );
    const data = { challenge: options.challenge, door: sha(JSON.stringify(door)) };
    return { options, step: await this.steps.start('passkey:new', CHALLENGE_MINUTES, data) };
  }

  /** The account and its passkey come together, or neither does. */
  async comeIn(
    door: Door,
    step: string | undefined,
    response: RegistrationResponseJSON,
    client: string,
    userAgent?: string,
  ): Promise<User> {
    const started = await this.steps.take<{ challenge: string; door: string }>(step, 'passkey:new');
    // The same door as a step before, so a code checked then covers this one alone.
    const same = started?.door === sha(JSON.stringify(door));
    const key = same ? await this.made(started?.challenge, response) : undefined;
    if (!key) {
      note('passkey refused while coming in');
      throw new ForbiddenException(problem('auth.passkeyRefused'));
    }
    const ready = async () => (q: Queryable, userId: number) => this.keep(q, userId, key, userAgent);
    return this.auth.comeIn(door, { name: 'passkey', ready }, client, true);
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
