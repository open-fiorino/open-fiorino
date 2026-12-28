import { createPrivateKey, createSign } from 'node:crypto';
import { normalizeAccount } from '../bank/parsers/index.js';
import {
  type AccountId,
  type BankChoice,
  BankSource,
  BankSyncError,
  type Credentials,
  type Fault,
  type Present,
  type Session,
  type SourceBalance,
  type SourceTransaction,
} from './source.js';

/** Codes of errors: https://enablebanking.com/docs/api/reference/#errorcode */
const CODES: Record<string, Fault> = {
  EXPIRED_SESSION: 'expired',
  CLOSED_SESSION: 'expired',
  REVOKED_SESSION: 'expired',
  SESSION_DOES_NOT_EXIST: 'expired',
  WRONG_SESSION_STATUS: 'expired',
  ACCOUNT_DOES_NOT_EXIST: 'expired',
  ASPSP_PSU_ACTION_REQUIRED: 'expired',
  ASPSP_RATE_LIMIT_EXCEEDED: 'limit',
  ASPSP_ERROR: 'bank',
  ASPSP_TIMEOUT: 'bank',
  ASPSP_ACCOUNT_NOT_ACCESSIBLE: 'bank',
  WRONG_ASPSP_PROVIDED: 'bank',
  ACCESS_DENIED: 'key',
  UNAUTHORIZED_ACCESS: 'key',
  UNAUTHORIZED_IP: 'key',
  AUTHORIZATION_NOT_PROVIDED: 'key',
  REDIRECT_URI_NOT_ALLOWED: 'returnAddress',
  NO_ACCOUNTS_ADDED: 'noAccounts',
  EXPIRED_AUTHORIZATION_CODE: 'refused',
  WRONG_AUTHORIZATION_CODE: 'refused',
  ALREADY_AUTHORIZED: 'refused',
};
/** The bank wants all of the headers of a present person or none of them. */
const HEADERS_REFUSED = ['PSU_HEADER_NOT_PROVIDED', 'PSU_HEADER_INVALID'];
/** Longer than any account needs: a bank that never ends its pages does not hold the server. */
const MAX_PAGES = 1000;
const TIMEOUT_MS = 90_000;
/** Consents end a little before the longest the bank allows, as clocks differ. */
const MARGIN_SECONDS = 300;
const HALF_YEAR_SECONDS = 180 * 86_400;

interface AccountAnswer {
  uid?: string | null;
  account_id?: AccountId | null;
  name?: string | null;
  details?: string | null;
  product?: string | null;
  currency?: string | null;
  cash_account_type?: string | null;
  identification_hash: string;
  identification_hashes?: string[] | null;
}

const b64 = (x: object) => Buffer.from(JSON.stringify(x)).toString('base64url');

/** The proof that the question comes from the person's application: https://enablebanking.com/docs/api/reference/#authentication */
export function signedToken({ appId, privateKey }: Credentials, now = Date.now()): string {
  const iat = Math.floor(now / 1000);
  const text = `${b64({ typ: 'JWT', alg: 'RS256', kid: appId })}.${b64({
    iss: 'enablebanking.com',
    aud: 'api.enablebanking.com',
    iat,
    exp: iat + 600,
  })}`;
  return `${text}.${createSign('RSA-SHA256').update(text).sign(privateKey, 'base64url')}`;
}

/** Whether a text is an RSA private key the provider can use, without a password. */
export function isPrivateKey(pem: string): boolean {
  // `createPrivateKey` alone would not tell a key of another kind.
  if (!/^-----BEGIN (RSA )?PRIVATE KEY-----/.test(pem.trim())) return false;
  try {
    const key = createPrivateKey(pem);
    return key.asymmetricKeyType === 'rsa' && (key.asymmetricKeyDetails?.modulusLength ?? 0) >= 2048;
  } catch {
    return false;
  }
}

/** Enable Banking (enablebanking.com), account information only. */
export class EnableBanking extends BankSource {
  constructor(private readonly base = 'https://api.enablebanking.com') {
    super();
  }

  async check(who: Credentials, returnTo: string): Promise<void> {
    const app = await this.ask<{ active?: boolean; redirect_urls?: string[] }>(who, 'GET', '/application');
    if (!app.redirect_urls?.includes(returnTo)) throw new BankSyncError('returnAddress');
    if (!app.active) throw new BankSyncError('inactive');
  }

  async banks(who: Credentials, country: string): Promise<BankChoice[]> {
    const query = new URLSearchParams({ country, psu_type: 'personal', service: 'AIS' });
    const { aspsps } = await this.ask<{
      aspsps: { name: string; country: string; maximum_consent_validity?: number }[];
    }>(who, 'GET', `/aspsps?${query}`);
    return aspsps.map((a) => ({
      name: a.name,
      country: a.country,
      maxConsent: a.maximum_consent_validity || HALF_YEAR_SECONDS,
    }));
  }

  async start(
    who: Credentials,
    bank: BankChoice,
    trip: { returnTo: string; state: string; language: string },
  ): Promise<string> {
    const seconds = Math.min(bank.maxConsent, HALF_YEAR_SECONDS) - MARGIN_SECONDS;
    const { url } = await this.ask<{ url: string }>(who, 'POST', '/auth', {
      access: {
        valid_until: new Date(Date.now() + seconds * 1000).toISOString(),
        balances: true,
        transactions: true,
      },
      aspsp: { name: bank.name, country: bank.country },
      state: trip.state,
      redirect_url: trip.returnTo,
      psu_type: 'personal',
      language: trip.language,
    });
    // The browser goes there, so nothing but a page may come.
    if (!URL.canParse(url) || !['https:', new URL(this.base).protocol].includes(new URL(url).protocol))
      throw new BankSyncError('provider', 'address of the bank');
    return url;
  }

  async open(who: Credentials, code: string): Promise<Session> {
    const s = await this.ask<{
      session_id: string;
      accounts: AccountAnswer[];
      access: { valid_until: string };
    }>(who, 'POST', '/sessions', { code });
    return {
      id: s.session_id,
      validUntil: s.access.valid_until,
      accounts: s.accounts.map((a) => ({
        hash: a.identification_hash,
        hashes: a.identification_hashes ?? [],
        uid: a.uid ?? null,
        number: numberOf(a.account_id),
        name: (a.product || a.details || a.name || '').trim().slice(0, 100),
        currency: a.currency ?? 'PLN',
        kind: a.cash_account_type ?? 'OTHR',
      })),
    };
  }

  async close(who: Credentials, session: string): Promise<void> {
    await this.ask(who, 'DELETE', `/sessions/${encodeURIComponent(session)}`);
  }

  async transactions(who: Credentials, uid: string, from: string | null, present?: Present) {
    if (!from) return this.pages(who, uid, { strategy: 'longest' }, present);
    try {
      return await this.pages(who, uid, { date_from: from, strategy: 'default' }, present);
    } catch (e) {
      if (!(e instanceof BankSyncError && e.code === 'WRONG_TRANSACTIONS_PERIOD')) throw e;
      // Older than the bank gives now: as much of it as there is.
      return this.pages(who, uid, { date_from: from, strategy: 'longest' }, present);
    }
  }

  /** The pages end when no key of the next one comes; an empty page may still have one. */
  private async pages(who: Credentials, uid: string, query: Record<string, string>, present?: Present) {
    const all: SourceTransaction[] = [];
    let next: string | null | undefined;
    for (let n = 0; n < MAX_PAGES; n++) {
      const q = new URLSearchParams({ ...query, ...(next ? { continuation_key: next } : {}) });
      const page = await this.ask<{
        transactions: SourceTransaction[];
        continuation_key?: string | null;
      }>(who, 'GET', `/accounts/${encodeURIComponent(uid)}/transactions?${q}`, undefined, present);
      all.push(...page.transactions);
      if (!page.continuation_key) return all;
      if (page.continuation_key === next) throw new BankSyncError('bank', 'the same page again');
      next = page.continuation_key;
    }
    throw new BankSyncError('bank', 'too many pages');
  }

  async balances(who: Credentials, uid: string, present?: Present): Promise<SourceBalance[]> {
    const path = `/accounts/${encodeURIComponent(uid)}/balances`;
    return (await this.ask<{ balances: SourceBalance[] }>(who, 'GET', path, undefined, present)).balances;
  }

  private async ask<T>(
    who: Credentials,
    method: 'GET' | 'POST' | 'DELETE',
    path: string,
    body?: object,
    present?: Present,
  ): Promise<T> {
    let res: Response;
    let answer: unknown;
    try {
      res = await fetch(new URL(path, this.base), {
        method,
        headers: {
          ...present,
          Authorization: `Bearer ${signedToken(who)}`,
          ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        ...(body && { body: JSON.stringify(body) }),
        redirect: 'error',
        signal: AbortSignal.timeout(TIMEOUT_MS),
      });
      answer = await res.json().catch(() => null);
    } catch (e) {
      throw new BankSyncError('offline', e instanceof Error ? e.name : 'no answer');
    }
    if (res.ok && answer && typeof answer === 'object') return answer as T;
    // Its `message` and `detail` may repeat what was sent, so only a known code goes on.
    const said = (answer as { error?: unknown } | null)?.error;
    const code = typeof said === 'string' && /^[A-Z_]{3,60}$/.test(said) ? said : `HTTP ${res.status}`;
    if (present && HEADERS_REFUSED.includes(code)) return this.ask(who, method, path, body);
    throw new BankSyncError(CODES[code] ?? byStatus(res.status), code);
  }
}

const byStatus = (status: number): Fault =>
  status === 401 || status === 403 ? 'key' : status === 429 ? 'limit' : 'provider';

/** All digits of a number, as files of banks have it; a card or another account keeps what it has. */
export const numberOf = (id: AccountId | null | undefined): string =>
  normalizeAccount(id?.iban || id?.other?.identification || '');
