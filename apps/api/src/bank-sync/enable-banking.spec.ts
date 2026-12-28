import { generateKeyPairSync } from 'node:crypto';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bankTx, FakeEnableBanking } from '../testing/enable-banking-server.js';
import { EnableBanking, isPrivateKey, numberOf, signedToken } from './enable-banking.js';
import { BankSyncError, type Credentials } from './source.js';

const RETURN = 'https://openfiorino.example.com/import/bank';
const fake = new FakeEnableBanking();
let source: EnableBanking;
let who: Credentials;

beforeAll(async () => {
  await fake.start();
  source = new EnableBanking(fake.url);
  who = { appId: fake.appId, privateKey: fake.privateKey };
});
afterAll(() => fake.stop());
beforeEach(() => {
  fake.errors.clear();
  fake.active = true;
  fake.returnTo = RETURN;
  fake.shortHistory = Infinity;
  fake.asked.length = 0;
  fake.accounts = [
    {
      hash: 'h1',
      account_id: { iban: 'PL61 1090 1014 0000 0712 1981 2874' },
      product: 'Konto osobiste',
      transactions: [1, 2, 3, 4, 5].map((n) => bankTx(`r${n}`, n * 30, -n, 'Sklep', 'Zakupy')),
      balances: [{ balance_type: 'CLBD', balance_amount: { currency: 'PLN', amount: '10.00' } }],
    },
  ];
});

const fault = (work: Promise<unknown>) =>
  work.then(
    () => 'none',
    (e: unknown) => (e instanceof BankSyncError ? `${e.fault} ${e.code}` : String(e)),
  );
const uid = async () => (await source.open(who, fake.code())).accounts[0]!.uid!;

describe('the signed token', () => {
  const part = (t: string, n: number) => JSON.parse(Buffer.from(t.split('.')[n]!, 'base64url').toString());

  it('says who asks whom and lasts ten minutes', () => {
    const token = signedToken(who, 1_800_000_000_500);
    expect(part(token, 0)).toEqual({ typ: 'JWT', alg: 'RS256', kid: fake.appId });
    expect(part(token, 1)).toEqual({
      iss: 'enablebanking.com',
      aud: 'api.enablebanking.com',
      iat: 1_800_000_000,
      exp: 1_800_000_600,
    });
  });

  it('is refused with another key', async () => {
    const other = new FakeEnableBanking();
    expect(await fault(source.check({ ...who, privateKey: other.privateKey }, RETURN))).toBe(
      'key UNAUTHORIZED_ACCESS',
    );
  });
});

it('a private key is RSA of at least 2048 bits, in PEM and without a password', () => {
  const rsa = (
    type: 'pkcs1' | 'pkcs8',
    modulusLength = 2048,
    cipher?: { cipher: string; passphrase: string },
  ) =>
    generateKeyPairSync('rsa', {
      modulusLength,
      publicKeyEncoding: { type: 'spki', format: 'pem' },
      privateKeyEncoding: { type, format: 'pem', ...cipher },
    });
  expect(isPrivateKey(rsa('pkcs8').privateKey)).toBe(true);
  expect(isPrivateKey(`\n${rsa('pkcs1').privateKey}`)).toBe(true);
  expect(isPrivateKey(rsa('pkcs8').publicKey)).toBe(false);
  expect(isPrivateKey(rsa('pkcs8', 1024).privateKey)).toBe(false);
  expect(isPrivateKey(rsa('pkcs8', 2048, { cipher: 'aes-256-cbc', passphrase: 'x' }).privateKey)).toBe(false);
  const ec = generateKeyPairSync('ec', {
    namedCurve: 'P-256',
    publicKeyEncoding: { type: 'spki', format: 'pem' },
    privateKeyEncoding: { type: 'pkcs8', format: 'pem' },
  });
  expect(isPrivateKey(ec.privateKey)).toBe(false);
  expect(isPrivateKey('-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----')).toBe(false);
});

it('an application must be active and know the return address', async () => {
  expect(await fault(source.check(who, RETURN))).toBe('none');
  expect(await fault(source.check(who, 'https://other.example.com/import/bank'))).toBe(
    'returnAddress returnAddress',
  );
  fake.active = false;
  expect(await fault(source.check(who, RETURN))).toBe('inactive inactive');
});

describe('a consent', () => {
  it('asks for reading alone, for at most what the bank and half a year allow', async () => {
    const bank = { name: 'Bank Testowy', country: 'PL', maxConsent: 90 * 86_400 };
    const url = await source.start(who, bank, { returnTo: RETURN, state: 's', language: 'pl' });
    expect(new URL(url).pathname).toBe('/login');
    expect(fake.auth).toMatchObject({
      access: { balances: true, transactions: true },
      aspsp: { name: 'Bank Testowy', country: 'PL' },
      state: 's',
      redirect_url: RETURN,
      psu_type: 'personal',
      language: 'pl',
    });
    const days = () =>
      (Date.parse((fake.auth!['access'] as { valid_until: string }).valid_until) - Date.now()) / 86_400_000;
    expect(days()).toBeGreaterThan(89.9);
    expect(days()).toBeLessThan(90);
    await source.start(who, { ...bank, maxConsent: 1e9 }, { returnTo: RETURN, state: 's', language: 'pl' });
    expect(days()).toBeLessThan(180);
  });

  it('gives the accounts, and a code works once', async () => {
    const code = fake.code();
    expect((await source.open(who, code)).accounts).toEqual([
      {
        hash: 'h1',
        hashes: ['h1'],
        uid: expect.any(String),
        number: '61109010140000071219812874',
        name: 'Konto osobiste',
        currency: 'PLN',
        kind: 'CACC',
      },
    ]);
    expect(await fault(source.open(who, code))).toBe('refused WRONG_AUTHORIZATION_CODE');
  });
});

describe('transactions', () => {
  it('all pages of the longest history, then only from a day', async () => {
    const id = await uid();
    expect(await source.transactions(who, id, null)).toHaveLength(5);
    expect(fake.questions('/transactions').map((q) => q.query)).toEqual([
      { strategy: 'longest' },
      { strategy: 'longest', continuation_key: '2' },
      { strategy: 'longest', continuation_key: '4' },
    ]);
    const from = new Date(Date.now() - 70 * 86_400_000).toISOString().slice(0, 10);
    expect(await source.transactions(who, id, from)).toHaveLength(2);
  });

  it('a day older than the bank gives now brings as much as there is', async () => {
    const id = await uid();
    fake.shortHistory = 10;
    const from = new Date(Date.now() - 70 * 86_400_000).toISOString().slice(0, 10);
    expect(await source.transactions(who, id, from)).toHaveLength(2);
    expect(fake.questions('/transactions').map((q) => q.query['strategy'])).toEqual(['default', 'longest']);
  });

  it('headers of the browser go only with a person, and are left out when the bank refuses them', async () => {
    const id = await uid();
    await source.balances(who, id);
    await source.balances(who, id, { 'Psu-Ip-Address': '203.0.113.5' });
    expect(fake.questions('/balances').map((q) => q.present)).toEqual([[], ['psu-ip-address']]);
    fake.errors.set('balances', { status: 422, error: 'PSU_HEADER_NOT_PROVIDED' });
    expect(await fault(source.balances(who, id, { 'Psu-Ip-Address': '203.0.113.5' }))).toBe(
      'provider PSU_HEADER_NOT_PROVIDED',
    );
    expect(fake.questions('/balances').at(-1)!.present).toEqual([]);
  });
});

describe('errors', () => {
  it('each kind has a name of its own, and none repeats what the provider wrote', async () => {
    const id = await uid();
    for (const [status, error, expected] of [
      [401, 'EXPIRED_SESSION', 'expired'],
      [429, 'ASPSP_RATE_LIMIT_EXCEEDED', 'limit'],
      [429, 'OTHER_LIMIT', 'limit'],
      [400, 'ASPSP_ERROR', 'bank'],
      [401, 'SOMETHING_NEW', 'key'],
      [500, 'OOPS', 'provider'],
    ] as const) {
      fake.errors.set('balances', { status, error });
      expect(await fault(source.balances(who, id)), error).toBe(`${expected} ${error}`);
    }
    fake.errors.set('balances', { status: 500, error: 'Bearer x.y.z' });
    expect(await fault(source.balances(who, id))).toBe('provider HTTP 500');
  });

  it('a closed session is an ended consent, and no answer is said as such', async () => {
    const session = await source.open(who, fake.code());
    await source.close(who, session.id);
    expect(await fault(source.balances(who, session.accounts[0]!.uid!))).toBe('expired CLOSED_SESSION');
    expect(await fault(new EnableBanking('http://127.0.0.1:1').banks(who, 'PL'))).toBe('offline TypeError');
  });
});

it('a number keeps its digits as files have them', () => {
  expect(numberOf({ iban: 'PL61109010140000071219812874' })).toBe('61109010140000071219812874');
  expect(numberOf({ other: { identification: '1234 5678 9012' } })).toBe('123456789012');
  expect(numberOf(null)).toBe('');
});
