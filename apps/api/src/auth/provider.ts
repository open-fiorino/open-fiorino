import {
  ConflictException,
  ForbiddenException,
  HttpException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import type { Configuration, IDToken } from 'openid-client';
import { logLine } from '../common/log.js';
import { publicUrl } from '../common/public-url.js';
import { Db } from '../db/db.service.js';
import { problem, tr } from '../i18n/texts.js';
import { Attempts } from './attempts.js';
import { AuthService, takeOr429, type User } from './auth.service.js';
import type { Entrance, FirstWay } from './doors.js';
import { note } from './journal.js';
import { providerSettings } from './provider-settings.js';
import { Steps } from './steps.js';
import { Ways } from './ways.js';

/** How long a trip to the provider may take. */
export const TRIP_MINUTES = 10;
/** Where the provider sends people back; the one address to give it. */
export const RETURN_PATH = '/api/auth/oidc/return';
const HOUR = 3_600_000;

export interface ProviderAccount {
  id: number;
  shown: string;
  createdAt: Date;
  usedAt: Date | null;
}

export type Reason = 'sign-in' | 'connect' | 'confirm' | 'come-in';

/** Who came back from the provider and waits for the person to accept the form of a new account. */
interface Newcomer {
  door: Entrance;
  sub: string;
  shown: string;
  name: string;
  email: string;
}

/** What the server remembers while the person is at the provider: their cookie of a session does not come back. */
interface Trip {
  why: Reason;
  state: string;
  nonce: string;
  verifier: string;
  next: string;
  /** The person and the session that connects or confirms. */
  userId?: number;
  session?: string;
  /** The way in of somebody without an account, or with a one-time link. */
  door?: Entrance;
  /** Seconds since 1970. */
  since: number;
}

/** How a trip ended; the page the person lands on says it in words. */
export type Problem = 'known' | 'unknown' | 'taken' | 'refused' | 'cancelled';
export type Landing =
  | { to: string; user?: User; problem?: Problem }
  /** Two-step sign-in is on: the code comes before any session. */
  | { to: string; step: string };

/** Only an address of this app, never another site. */
export function inside(next: string | undefined): string {
  if (!next?.startsWith('/')) return '/';
  const url = URL.canParse(next, 'http://inside') ? new URL(next, 'http://inside') : undefined;
  return url?.origin === 'http://inside' ? `${url.pathname}${url.search}${url.hash}` : '/';
}

/** Connects, or says whose the account already is. */
const CONNECT = `INSERT INTO provider_accounts (user_id, issuer, sub, shown) VALUES ($1, $2, $3, $4)
  ON CONFLICT (issuer, sub) DO UPDATE SET shown = CASE WHEN provider_accounts.user_id = $1 THEN excluded.shown
    ELSE provider_accounts.shown END RETURNING user_id AS "userId"`;

/** The page of the door, where the person comes back to. */
const page = (door: Entrance) =>
  ({
    register: () =>
      door.kind === 'register' && door.invite ? `/join/${encodeURIComponent(door.invite)}` : '/sign-in',
    join: () => `/invite/${encodeURIComponent('token' in door ? door.token : '')}`,
    access: () => `/access/${encodeURIComponent('token' in door ? door.token : '')}`,
  })[door.kind]();

/** Loaded with the first trip, so a server without a provider does not keep it in memory. */
const library = () => import('openid-client');

/**
 * Signing in through an OpenID Connect provider: a trip to its page and back. The person is known by the provider and
 * their number there, never by the e-mail, and only after connecting it here themselves.
 */
@Injectable()
export class Provider {
  private readonly log = new Logger('Provider');
  private readonly starts = new Attempts(100, 5 * 60_000);
  /** What the provider says of itself, asked when first needed and again after an hour. */
  private known?: { at: number; config: Promise<Configuration> };

  constructor(
    private readonly db: Db,
    private readonly steps: Steps,
    private readonly ways: Ways,
    private readonly auth: AuthService,
  ) {}

  list(userId: number): Promise<ProviderAccount[]> {
    return this.db.query<ProviderAccount>(
      `SELECT id, shown, created_at AS "createdAt", used_at AS "usedAt" FROM provider_accounts
       WHERE user_id = $1 AND issuer = $2 ORDER BY id`,
      [userId, providerSettings().issuer],
    );
  }

  async disconnect(userId: number, id: number): Promise<void> {
    await this.ways.remove(userId, async (q) => {
      const [gone] = await q.query(
        'DELETE FROM provider_accounts WHERE id = $1 AND user_id = $2 RETURNING id',
        [id, userId],
      );
      if (!gone) throw new NotFoundException(problem('auth.noProviderAccount'));
    });
    note(`account of the provider ${id} disconnected`, userId);
  }

  /** The address to go to, and what the browser keeps until it is back. */
  async start(
    why: Reason,
    next: string | undefined,
    client: string,
    who?: { userId: number; session: string } | { door: Entrance },
  ): Promise<{ url: string; step: string }> {
    takeOr429(this.starts, client);
    const oidc = await library();
    const config = await this.provider();
    const [state, nonce, verifier] = [oidc.randomState(), oidc.randomNonce(), oidc.randomPKCECodeVerifier()];
    const url = oidc.buildAuthorizationUrl(config, {
      redirect_uri: `${publicUrl()}${RETURN_PATH}`,
      scope: 'openid email profile',
      state,
      nonce,
      code_challenge: await oidc.calculatePKCECodeChallenge(verifier),
      code_challenge_method: 'S256',
      // A proof means signing in there anew, not that a session there is still open.
      ...(why === 'confirm' && { prompt: 'login', max_age: '0' }),
    });
    const trip: Trip = { why, state, nonce, verifier, next: inside(next), since: now(), ...who };
    return { url: url.href, step: await this.steps.start('oidc', TRIP_MINUTES, trip) };
  }

  /** Somebody without a way in yet. The door is checked first, with the code of two-step sign-in, and not used up. */
  async startComingIn(door: Entrance, client: string): Promise<{ url: string; step: string }> {
    await this.auth.mayEnter(door, client);
    return this.start('come-in', page(door), client, { door });
  }

  /** What the provider said about the person, to fill the form in. */
  async newcomer(step: string | undefined): Promise<Newcomer> {
    const who = await this.steps.look<Newcomer>(step, 'oidc:new');
    if (!who) throw new UnauthorizedException(problem('auth.tooLate'));
    return who;
  }

  /** The person accepted the form: the account and its connection are made together. */
  async comeIn(
    step: string | undefined,
    { name, email }: { name: string; email?: string },
    client: string,
  ): Promise<User> {
    const who = await this.newcomer(step);
    const door =
      who.door.kind === 'register' ? { ...who.door, name, email: email ?? who.email } : { ...who.door, name };
    try {
      const user = await this.auth.comeIn(door, this.firstWay(who.sub, who.shown), client, true);
      await this.steps.take(step, 'oidc:new');
      return user;
    } catch (e) {
      const { code } = (e instanceof ConflictException ? e.getResponse() : {}) as { code?: string };
      if (code !== 'auth.accountExists') throw e;
      const told = { message: tr('auth.connectInstead', { name: providerSettings().name }), code };
      throw new ConflictException(told, { cause: e });
    }
  }

  private firstWay(sub: string, shown: string): FirstWay {
    const { issuer } = providerSettings();
    return {
      name: 'account of the provider',
      ready: async () => async (q, userId) => {
        const [row] = await q.query<{ userId: number }>(CONNECT, [userId, issuer, sub, shown]);
        if (row?.userId !== userId) throw new ConflictException(problem('auth.providerTaken'));
      },
    };
  }

  /** The person is back; `query` is what the provider added to the address. */
  async back(step: string | undefined, query: string, client: string): Promise<Landing> {
    const trip = await this.steps.take<Trip>(step, 'oidc');
    // Another browser, a second time, or too late.
    if (!trip) return this.refused(undefined, 'no trip');
    if (new URLSearchParams(query).get('error') === 'access_denied') return this.end(trip, 'cancelled');
    this.auth.countTry(client);
    let said: { claims: IDToken; shown: string };
    try {
      said = await this.ask(trip, query);
    } catch (e) {
      return this.refused(trip, kindOf(e));
    }
    const landing = await this.settle(trip, said.claims, said.shown, client);
    if (!('problem' in landing)) this.auth.forgetTry(client);
    return landing;
  }

  /** The code of two-step sign-in after a trip; the same limits as after a password. */
  async withCode(step: string | undefined, code: string): Promise<{ user: User; next: string }> {
    const waiting = await this.steps.look<{ userId: number; next: string }>(step, 'oidc:code');
    const user = waiting && (await this.auth.person(waiting.userId));
    if (!user) throw new UnauthorizedException(problem('auth.tooLate'));
    await this.auth.checkCode(user.id, code, ForbiddenException);
    if (!(await this.steps.take(step, 'oidc:code'))) throw new UnauthorizedException(problem('auth.tooLate'));
    note('signed in through the provider, with a code', user.id);
    return { user, next: waiting.next };
  }

  private async provider(): Promise<Configuration> {
    if (!this.known || this.known.at < Date.now() - HOUR) {
      this.known = { at: Date.now(), config: this.discover() };
    }
    try {
      return await this.known.config;
    } catch (e) {
      this.known = undefined;
      this.log.warn(logLine`the provider does not answer: ${kindOf(e)}`);
      const { name } = providerSettings();
      throw new HttpException(
        { message: tr('auth.providerDown', { name }), code: 'auth.providerDown' },
        424,
        { cause: e },
      );
    }
  }

  private async discover(): Promise<Configuration> {
    const oidc = await library();
    const { issuer, clientId, clientSecret } = providerSettings();
    const url = new URL(issuer);
    const execute = [
      oidc.enableNonRepudiationChecks,
      ...(url.protocol === 'http:' ? [oidc.allowInsecureRequests] : []),
    ];
    const found = await oidc.discovery(url, clientId, undefined, undefined, { execute, timeout: 10 });
    const server = found.serverMetadata();
    // The way the standard names first, unless the provider takes only the other.
    const takes = server.token_endpoint_auth_methods_supported ?? ['client_secret_basic'];
    const sign = takes.includes('client_secret_basic')
      ? oidc.ClientSecretBasic(clientSecret)
      : oidc.ClientSecretPost(clientSecret);
    const config = new oidc.Configuration(server, clientId, clientSecret, sign);
    for (const set of execute) set(config);
    config.timeout = 10;
    return config;
  }

  /** Trades the code for the word of the provider on who it is; the library checks everything the standard asks. */
  private async ask(trip: Trip, query: string): Promise<{ claims: IDToken; shown: string }> {
    const oidc = await library();
    const config = await this.provider();
    // The address as the provider knows it, whatever stands between it and the app.
    const tokens = await oidc.authorizationCodeGrant(
      config,
      new URL(`${publicUrl()}${RETURN_PATH}?${query}`),
      {
        pkceCodeVerifier: trip.verifier,
        expectedState: trip.state,
        expectedNonce: trip.nonce,
        idTokenExpected: true,
      },
    );
    const claims = tokens.claims()!;
    // A provider that says when the person signed in must say it was now; one that does not is a weaker proof.
    if (trip.why === 'confirm' && claims.auth_time !== undefined && claims.auth_time < trip.since - 60)
      throw new Error('an old sign-in');
    const told = [claims['email'], claims['preferred_username'], claims['name']];
    if (trip.why !== 'sign-in' && trip.why !== 'confirm' && typeof told[0] !== 'string') {
      const more = await oidc.fetchUserInfo(config, tokens.access_token, claims.sub).catch(() => undefined);
      told.unshift(more?.email);
      Object.assign(claims, { ...more, ...claims });
    }
    const shown = told.find((t) => typeof t === 'string' && t) as string | undefined;
    return { claims, shown: (shown ?? claims.sub).slice(0, 200) };
  }

  private async settle(trip: Trip, claims: IDToken, shown: string, client: string): Promise<Landing> {
    const { sub } = claims;
    const { issuer } = providerSettings();
    if (trip.why === 'connect') {
      // The session that started it may have been closed meanwhile.
      if (!trip.userId || !(await this.auth.isOpen(trip.userId, trip.session)))
        return this.refused(trip, 'no session');
      const row = await this.db.first<{ userId: number }>(CONNECT, [trip.userId, issuer, sub, shown]);
      if (row.userId !== trip.userId) {
        note('account of the provider is connected to somebody else', trip.userId);
        return this.end(trip, 'taken');
      }
      note('account of the provider connected', trip.userId);
      return { to: trip.next };
    }

    const row = await this.db.one<{ id: number; userId: number }>(
      'SELECT id, user_id AS "userId" FROM provider_accounts WHERE issuer = $1 AND sub = $2',
      [issuer, sub],
    );
    if (trip.why === 'come-in') return this.arrive(trip.door!, row?.userId, claims, shown, client);
    if (trip.why === 'confirm') {
      if (!trip.session || !row || row.userId !== trip.userId) return this.refused(trip, 'another person');
      await this.used(row.id);
      await this.auth.confirmedSession(row.userId, trip.session);
      return { to: trip.next };
    }
    const user = row && (await this.auth.person(row.userId));
    if (!row || !user) {
      note('sign-in failed: account of the provider is not connected', row?.userId);
      return this.end(trip, 'unknown');
    }
    await this.used(row.id);
    if (user.twoFactor) {
      const data = { userId: user.id, next: trip.next };
      return { to: '/sign-in?step=code', step: await this.steps.start('oidc:code', TRIP_MINUTES, data) };
    }
    note('signed in through the provider', user.id);
    return { to: trip.next, user };
  }

  /** With a one-time link the account is known, so there is nothing to fill in; a new one waits for the form. */
  private async arrive(
    door: Entrance,
    owner: number | undefined,
    claims: IDToken,
    shown: string,
    client: string,
  ): Promise<Landing> {
    const back = page(door);
    if (door.kind === 'access') {
      try {
        const { isNew } = await this.auth.accessLink(door.token, client);
        const user = await this.auth.comeIn(door, this.firstWay(claims.sub, shown), client, true);
        return { to: isNew ? '/start' : '/', user };
      } catch (e) {
        if (!(e instanceof HttpException)) throw e;
        return {
          to: `${back}?problem=${e instanceof ConflictException ? 'taken' : 'refused'}`,
          problem: 'taken',
        };
      }
    }
    if (owner !== undefined) return { to: `${back}?problem=known`, problem: 'known' };
    const text = (v: unknown, max: number) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
    const who: Newcomer = {
      door,
      sub: claims.sub,
      shown,
      name: text(claims['given_name'], 60) || text(claims['name'], 60),
      email: text(claims['email'], 200),
    };
    return { to: `${back}?step=new`, step: await this.steps.start('oidc:new', TRIP_MINUTES, who) };
  }

  private async used(id: number): Promise<void> {
    await this.db.query('UPDATE provider_accounts SET used_at = now() WHERE id = $1', [id]);
  }

  private refused(trip: Trip | undefined, kind: string): Landing {
    note(`provider refused: ${kind}`, trip?.userId);
    return this.end(trip, 'refused');
  }

  /** Back where the person set out from, with the name of what happened. */
  private end(trip: Trip | undefined, name: Problem): Landing {
    const from = trip && trip.why !== 'sign-in' ? trip.next : '/sign-in';
    const url = new URL(from, 'http://inside');
    url.searchParams.set('problem', name);
    if (trip?.why === 'sign-in' && trip.next !== '/') url.searchParams.set('next', trip.next);
    return { to: `${url.pathname}${url.search}`, problem: name };
  }
}

const now = () => Math.floor(Date.now() / 1000);

/** The kind of a failure for the log: the code of the library, never what the provider wrote. */
function kindOf(e: unknown): string {
  const { code, cause } = (e ?? {}) as { code?: unknown; cause?: { code?: unknown } };
  const kind = typeof code === 'string' ? code : cause?.code;
  if (typeof kind === 'string' && /^[\w-]{1,60}$/.test(kind)) return kind;
  return e instanceof Error ? e.name : 'unknown';
}
