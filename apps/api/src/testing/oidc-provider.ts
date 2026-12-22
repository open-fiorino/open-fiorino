import { createHash, generateKeyPairSync, type KeyObject, randomUUID, sign } from 'node:crypto';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';

const b64 = (v: object | Buffer) =>
  (Buffer.isBuffer(v) ? v : Buffer.from(JSON.stringify(v))).toString('base64url');
const keys = () => generateKeyPairSync('rsa', { modulusLength: 2048 });
const now = () => Math.floor(Date.now() / 1000);

export interface Someone {
  sub: string;
  email?: string;
  name?: string;
}

/**
 * An OpenID Connect provider for tests, on the loopback address and under a path, as Keycloak and Authentik have. It
 * asks nothing: whoever `person` says is signed in there comes back with a code. `spoil` changes the word it gives.
 */
export class FakeProvider {
  person: Someone | null = { sub: 'ola-1', email: 'ola@example.com' };
  /** Changes the claims of the next tokens; `badSignature` signs them with a key nobody knows. */
  spoil: ((claims: Record<string, unknown>) => Record<string, unknown>) | null = null;
  badSignature = false;
  /** Sends the browser back with another state. */
  otherState = false;
  /** Whether it takes the secret in the header or in the body. */
  secretIn: 'client_secret_basic' | 'client_secret_post' = 'client_secret_basic';
  /** What it was asked, without secrets. */
  readonly asked: { path: string; query: Record<string, string> }[] = [];
  issuer = '';

  private readonly codes = new Map<string, { nonce: string; challenge: string; to: string; who: Someone }>();
  private readonly own = keys();
  private readonly foreign = keys();
  private server: Server | null = null;

  constructor(
    readonly clientId = 'openfiorino',
    readonly clientSecret = 'tajemnica do testow: %/+',
  ) {}

  async start(port = 0): Promise<void> {
    this.server = createServer((req, res) => void this.answer(req, res));
    await new Promise<void>((done) => this.server!.listen(port, '127.0.0.1', done));
    const at = this.server.address();
    this.issuer = `http://127.0.0.1:${typeof at === 'object' && at ? at.port : 0}/realms/dom`;
  }

  async stop(): Promise<void> {
    this.server?.closeAllConnections();
    await new Promise<void>((done) => (this.server ? this.server.close(() => done()) : done()));
  }

  private async answer(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', this.issuer);
    const query = Object.fromEntries(url.searchParams);
    const path = url.pathname.replace('/realms/dom', '');
    this.asked.push({ path, query });
    const json = (body: object, status = 200) =>
      res.writeHead(status, { 'Content-Type': 'application/json' }).end(JSON.stringify(body));
    if (path === '/.well-known/openid-configuration')
      return json({
        issuer: this.issuer,
        authorization_endpoint: `${this.issuer}/authorize`,
        token_endpoint: `${this.issuer}/token`,
        userinfo_endpoint: `${this.issuer}/userinfo`,
        jwks_uri: `${this.issuer}/keys`,
        response_types_supported: ['code'],
        subject_types_supported: ['public'],
        id_token_signing_alg_values_supported: ['RS256'],
        token_endpoint_auth_methods_supported: [this.secretIn],
      });
    if (path === '/keys')
      return json({
        keys: [{ ...this.own.publicKey.export({ format: 'jwk' }), kid: 'k1', alg: 'RS256', use: 'sig' }],
      });
    if (path === '/authorize') {
      const back = new URL(query['redirect_uri']!);
      back.searchParams.set('state', this.otherState ? 'inny' : query['state']!);
      if (this.person) {
        const code = randomUUID();
        this.codes.set(code, {
          nonce: query['nonce']!,
          challenge: query['code_challenge']!,
          to: query['redirect_uri']!,
          who: this.person,
        });
        back.searchParams.set('code', code);
      } else back.searchParams.set('error', 'access_denied');
      return res.writeHead(302, { Location: back.href }).end();
    }
    if (path === '/token') {
      const chunks: Buffer[] = [];
      for await (const c of req) chunks.push(c as Buffer);
      const form = new URLSearchParams(Buffer.concat(chunks).toString());
      const given = this.codes.get(form.get('code') ?? '');
      this.codes.delete(form.get('code') ?? '');
      const verifier = createHash('sha256')
        .update(form.get('code_verifier') ?? '')
        .digest('base64url');
      if (!this.knows(req, form)) return json({ error: 'invalid_client' }, 401);
      if (given?.challenge !== verifier || given.to !== form.get('redirect_uri'))
        return json({ error: 'invalid_grant' }, 400);
      const { sub, email, name } = given.who;
      const claims = {
        iss: this.issuer,
        aud: this.clientId,
        sub,
        email,
        name,
        nonce: given.nonce,
        iat: now(),
        exp: now() + 300,
        auth_time: now(),
      };
      return json({
        access_token: `at-${sub}`,
        token_type: 'Bearer',
        id_token: this.signed(this.spoil?.(claims) ?? claims),
      });
    }
    return json({ error: 'not_found' }, 404);
  }

  private knows(req: IncomingMessage, form: URLSearchParams): boolean {
    if (this.secretIn === 'client_secret_post')
      return form.get('client_id') === this.clientId && form.get('client_secret') === this.clientSecret;
    const [id, secret] = Buffer.from((req.headers.authorization ?? '').replace('Basic ', ''), 'base64')
      .toString()
      .split(':')
      .map((v) => decodeURIComponent(v.replaceAll('+', ' ')));
    return id === this.clientId && secret === this.clientSecret;
  }

  private signed(claims: object): string {
    const text = `${b64({ alg: 'RS256', kid: 'k1' })}.${b64(claims)}`;
    const key: KeyObject = (this.badSignature ? this.foreign : this.own).privateKey;
    return `${text}.${b64(sign('sha256', Buffer.from(text), key))}`;
  }
}
