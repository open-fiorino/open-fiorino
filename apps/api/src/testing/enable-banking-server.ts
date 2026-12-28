import { createVerify, generateKeyPairSync, randomUUID } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import type { AccountId, SourceBalance, SourceTransaction } from '../bank-sync/source.js';
import { addDays, today } from '../common/dates.js';

export interface FakeAccount {
  hash: string;
  account_id?: AccountId;
  product?: string;
  currency?: string;
  cash_account_type?: string;
  transactions: SourceTransaction[];
  balances: SourceBalance[];
}

/** An invented booked transaction, `back` days ago; below zero it leaves the account. */
export const bankTx = (
  ref: string | null,
  back: number,
  amount: number,
  party: string,
  title: string,
  more: SourceTransaction = {},
): SourceTransaction => {
  const date = addDays(today(), -back);
  return {
    entry_reference: ref,
    transaction_amount: { currency: 'PLN', amount: Math.abs(amount).toFixed(2) },
    credit_debit_indicator: amount < 0 ? 'DBIT' : 'CRDT',
    status: 'BOOK',
    booking_date: date,
    transaction_date: date,
    ...(amount < 0 ? { creditor: { name: party } } : { debtor: { name: party } }),
    remittance_information: [title],
    ...more,
  };
};

/**
 * A pretended Enable Banking on the loopback address. It checks the signature of every question with the key it gave
 * out, gives two transactions a page, and remembers what it was asked. It repeats the token in its errors, as a careless
 * provider might.
 */
export class FakeEnableBanking {
  readonly appId = randomUUID();
  readonly privateKey: string;
  private readonly publicKey: string;
  url = '';
  active = true;
  returnTo = '';
  /** Where the page of the bank sends the browser in a test, as nothing listens at `returnTo`. */
  landing = '';
  /** The person says no at the bank. */
  denied = false;
  accounts: FakeAccount[] = [];
  banks = ['Bank Testowy', 'Drugi Bank'];
  /** Seconds a bank lets a consent last. */
  maxConsent = 180 * 86_400;
  /** Days back the bank still gives, unless the longest history is asked for. */
  shortHistory = Infinity;
  /** Answers with this error instead: by the last part of the path, such as `transactions`. */
  readonly errors = new Map<string, { status: number; error: string }>();
  /** Every question: the method and path, its query, and headers of the person's browser. */
  readonly asked: { path: string; query: Record<string, string>; present: string[] }[] = [];
  readonly sessions = new Map<string, { uids: Map<string, FakeAccount>; open: boolean }>();
  /** What the last start of a consent sent. */
  auth: Record<string, unknown> | null = null;
  private readonly codes = new Set<string>();
  private server: Server | null = null;

  constructor() {
    const pair = generateKeyPairSync('rsa', {
      modulusLength: 2048,
      privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
      publicKeyEncoding: { type: 'spki', format: 'pem' },
    });
    this.privateKey = pair.privateKey;
    this.publicKey = pair.publicKey;
  }

  async start(): Promise<void> {
    this.server = createServer((req, res) => void this.answer(req, res));
    await new Promise<void>((done) => this.server!.listen(0, '127.0.0.1', done));
    const at = this.server.address();
    this.url = `http://127.0.0.1:${typeof at === 'object' && at ? at.port : 0}`;
  }

  async stop(): Promise<void> {
    this.server?.closeAllConnections();
    await new Promise<void>((done) => (this.server ? this.server.close(() => done()) : done()));
  }

  /** A code the bank sends a person back with. */
  code(): string {
    const code = randomUUID();
    this.codes.add(code);
    return code;
  }

  questions(end: string) {
    return this.asked.filter((q) => q.path.endsWith(end));
  }

  private signed(req: IncomingMessage): boolean {
    const [head = '', body = '', sign = ''] = (req.headers.authorization ?? '')
      .replace(/^Bearer /, '')
      .split('.');
    if (!createVerify('RSA-SHA256').update(`${head}.${body}`).verify(this.publicKey, sign, 'base64url'))
      return false;
    const read = (s: string) => JSON.parse(Buffer.from(s, 'base64url').toString()) as Record<string, unknown>;
    const [h, b] = [read(head), read(body)];
    const [iat, exp, now] = [Number(b['iat']), Number(b['exp']), Date.now() / 1000];
    return (
      h['alg'] === 'RS256' &&
      h['typ'] === 'JWT' &&
      h['kid'] === this.appId &&
      b['iss'] === 'enablebanking.com' &&
      b['aud'] === 'api.enablebanking.com' &&
      iat <= now + 1 &&
      exp > now &&
      exp - iat <= 86_400
    );
  }

  private async answer(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://x');
    const parts = url.pathname.split('/').filter(Boolean).map(decodeURIComponent);
    const query = Object.fromEntries(url.searchParams);
    const present = Object.keys(req.headers).filter((h) => h.startsWith('psu-'));
    this.asked.push({ path: `${req.method} ${url.pathname}`, query, present });
    const send = (status: number, body: unknown) =>
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    const fail = (status: number, error: string) =>
      send(status, { code: status, error, message: `no: ${req.headers.authorization}`, detail: null });
    let raw = '';
    for await (const chunk of req) raw += String(chunk);
    const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
    if (parts[0] === 'login') {
      const back = new URL(this.landing);
      back.searchParams.set('state', query['state'] ?? '');
      if (this.denied) back.searchParams.set('error', 'access_denied');
      else back.searchParams.set('code', this.code());
      return res.writeHead(302, { Location: back.href }).end();
    }
    if (!this.signed(req)) return fail(401, 'UNAUTHORIZED_ACCESS');
    const wrong = this.errors.get(parts.at(-1)!) ?? this.errors.get(parts[0]!);
    if (wrong) return fail(wrong.status, wrong.error);

    const [what, id, of] = parts;
    if (what === 'application')
      return send(200, {
        name: 'Test',
        kid: this.appId,
        environment: 'PRODUCTION',
        active: this.active,
        redirect_urls: [this.returnTo],
      });
    if (what === 'aspsps')
      return send(200, {
        aspsps: this.banks.map((name) => ({
          name,
          country: 'PL',
          maximum_consent_validity: this.maxConsent,
        })),
      });
    if (what === 'auth') {
      this.auth = body;
      // Another site than the app, so a strict cookie does not come back from it.
      const to = new URL('/login', this.url.replace('127.0.0.1', 'localhost'));
      to.searchParams.set('state', String(body['state']));
      return send(200, { url: to.href, authorization_id: randomUUID(), psu_id_hash: 'x' });
    }
    if (what === 'sessions' && req.method === 'POST') {
      if (!this.codes.delete(String(body['code']))) return fail(400, 'WRONG_AUTHORIZATION_CODE');
      const session = randomUUID();
      const uids = new Map(this.accounts.map((a) => [randomUUID() as string, a]));
      this.sessions.set(session, { uids, open: true });
      const access = this.auth?.['access'] ?? {
        valid_until: new Date(Date.now() + 86_400_000).toISOString(),
      };
      return send(200, {
        session_id: session,
        access,
        accounts: [...uids].map(([uid, a]) => ({
          uid,
          account_id: a.account_id,
          product: a.product,
          currency: a.currency ?? 'PLN',
          cash_account_type: a.cash_account_type ?? 'CACC',
          identification_hash: a.hash,
          identification_hashes: [a.hash],
        })),
      });
    }
    if (what === 'sessions') {
      const session = this.sessions.get(id ?? '');
      if (!session) return fail(404, 'SESSION_DOES_NOT_EXIST');
      session.open = false;
      return send(200, { message: 'OK' });
    }
    const session = [...this.sessions.values()].find((s) => s.uids.has(id ?? ''));
    if (what !== 'accounts' || !session) return fail(404, 'ACCOUNT_DOES_NOT_EXIST');
    if (!session.open) return fail(401, 'CLOSED_SESSION');
    const account = session.uids.get(id!)!;
    if (of === 'balances') return send(200, { balances: account.balances });
    const from = query['date_from'] ?? '';
    if (query['strategy'] !== 'longest' && from < addDays(today(), -Math.min(this.shortHistory, 36_000)))
      return fail(422, 'WRONG_TRANSACTIONS_PERIOD');
    const all = account.transactions.filter((t) => (t.booking_date ?? '9') >= from);
    const start = Number(query['continuation_key'] ?? 0);
    const more = start + 2 < all.length;
    return send(200, {
      transactions: all.slice(start, start + 2),
      ...(more ? { continuation_key: String(start + 2) } : {}),
    });
  }
}
