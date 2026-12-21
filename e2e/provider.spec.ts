import { type APIRequestContext, type Browser, expect, type Page, test as base } from '@playwright/test';
import { codeAt, stepAt } from '../apps/api/src/auth/totp';
import { FakeProvider } from '../apps/api/src/testing/oidc-provider';
import { noSidewaysScroll } from './helpers';
import { ownServer } from './own-server';

const PASSWORD = 'correct-horse';
type Server = Awaited<ReturnType<typeof ownServer>>;

const settings = (p: FakeProvider) => ({
  SIGN_IN_METHODS: 'password,oidc',
  OIDC_ISSUER: p.issuer,
  OIDC_CLIENT_ID: p.clientId,
  OIDC_CLIENT_SECRET: p.clientSecret,
  OIDC_NAME: 'Domowe konto',
  TRUST_PROXY: '1',
});

/** A server with a provider at another address, so its return is one from another site, as in life. */
const test = base.extend<object, { at: { server: Server; provider: FakeProvider; home: string } }>({
  at: [
    async ({ browserName }, use, worker) => {
      const provider = new FakeProvider();
      await provider.start();
      const server = await ownServer(`provider_${browserName}_${worker.workerIndex}`, settings(provider));
      await use({ server, provider, home: server.baseURL.replace('127.0.0.1', 'localhost') });
      await server.stop();
      await provider.stop();
    },
    { scope: 'worker' },
  ],
});
test.beforeEach(({ at: { provider } }) =>
  Object.assign(provider, { spoil: null, badSignature: false, otherState: false, person: { sub: 'nikt' } }),
);

let people = 0;
async function person(browser: Browser, home: string, viewport?: { width: number; height: number } | null) {
  const page = await (await browser.newContext({ baseURL: home, viewport })).newPage();
  page.setDefaultTimeout(8000);
  const email = `o${Date.now()}-${people++}@example.com`;
  const made = await page.request.post('/api/auth/register', {
    data: { email, password: PASSWORD, name: 'Ola' },
  });
  expect(made.ok()).toBe(true);
  return { page, email, id: (await made.json()).id as number, r: page.request, sub: `sub-${email}` };
}
const start = async (r: APIRequestContext, why: string, next = '/') =>
  (await (await r.post(`/api/auth/oidc/${why}`, { data: { next } })).json()).url as string;
/** Goes to the provider and back; gives the address the browser ends at. */
const trip = async (page: Page, why: string, next?: string) => {
  await page.goto(await start(page.request, why, next));
  const url = new URL(page.url());
  return url.pathname + url.search;
};
const signedIn = async (r: APIRequestContext) => (await r.get('/api/auth/me')).status() === 200;
const sessions = (server: Server, id: number) =>
  server.sql('SELECT 1 FROM sessions WHERE user_id = $1', [id]);

test('connect, sign in, confirm and disconnect @phone', async ({ browser, viewport, at }) => {
  const { server, provider, home } = at;
  const { page, email, id, r, sub } = await person(browser, home, viewport);
  provider.person = { sub, email: 'ola@provider.example' };
  await page.goto('/settings/account');
  await expect(page.getByText('Hasło, Domowe konto')).toBeVisible();
  await page.getByRole('button', { name: 'Sposoby logowania' }).click();
  const card = page.locator('app-ways-card');
  await card.getByRole('button', { name: 'Połącz z Domowe konto' }).click();
  await expect(card.getByText('ola@provider.example')).toBeVisible();
  await expect(card.getByRole('button', { name: /^Połącz/ })).toHaveCount(0);
  await noSidewaysScroll(page);

  await r.post('/api/auth/logout');
  await page.goto('/settings/account');
  await expect(page).toHaveURL(/sign-in\?next=/);
  await noSidewaysScroll(page);
  await page.getByRole('button', { name: 'Zaloguj się przez Domowe konto' }).click();
  // Where the person was going.
  await expect(page).toHaveURL(/\/settings\/account$/);

  await server.sql('UPDATE sessions SET confirmed_at = NULL WHERE user_id = $1', [id]);
  await page.getByRole('button', { name: 'Sposoby logowania' }).click();
  const window = page.getByRole('dialog', { name: 'Potwierdź, że to Ty' });
  await noSidewaysScroll(page);
  await window.getByRole('button', { name: 'Potwierdź przez Domowe konto' }).click();
  await expect(card).toBeVisible();
  const asked = provider.asked.filter((a) => a.path === '/authorize');
  expect(asked.at(-1)!.query).toMatchObject({ prompt: 'login', max_age: '0', scope: 'openid email profile' });
  expect(asked.at(-2)!.query).not.toHaveProperty('prompt');

  // The last way stays.
  await card.getByRole('button', { name: 'Usuń hasło' }).click();
  await expect(card.getByText('Nie masz hasła')).toBeVisible();
  await card.getByRole('button', { name: 'Odłącz: ola@provider.example' }).click();
  await expect(card.getByText('To ostatni sposób logowania', { exact: false })).toBeVisible();
  await r.post('/api/auth/password', { data: { password: PASSWORD } });
  await page.reload();
  await card.getByRole('button', { name: 'Odłącz: ola@provider.example' }).click();
  await expect(card.getByText('ola@provider.example')).toHaveCount(0);

  await r.post('/api/auth/logout');
  expect(await trip(page, 'sign-in')).toBe('/sign-in?problem=unknown');
  await expect(page.getByText('nie jest połączone z żadnym kontem', { exact: false })).toBeVisible();
  await noSidewaysScroll(page);

  const log = server.lines.join('\n');
  expect(log).toMatch(new RegExp(`person ${id}: signed in through the provider`));
  expect(log).not.toMatch(
    new RegExp([email, sub, 'provider\\.example', 'at-sub', provider.clientSecret.slice(0, 9)].join('|')),
  );
  expect(await server.sql(`SELECT 1 FROM sign_in_steps WHERE data::text LIKE '%at-sub%'`)).toEqual([]);
});

test('the same e-mail at the provider lets nobody in and connects nothing', async ({ browser, at }) => {
  const { server, provider, home } = at;
  const { page, email, id, r } = await person(browser, home);
  provider.person = { sub: 'obcy', email };
  await r.post('/api/auth/logout');
  const before = await server.sql('SELECT id FROM users');
  expect(await trip(page, 'sign-in')).toBe('/sign-in?problem=unknown');
  expect(await signedIn(r)).toBe(false);
  expect(await sessions(server, id)).toEqual([]);
  expect(await server.sql(`SELECT 1 FROM provider_accounts WHERE sub = 'obcy'`)).toEqual([]);
  expect(await server.sql('SELECT id FROM users')).toEqual(before);
});

test('a word of the provider that is wrong in any way opens nothing', async ({ browser, at }) => {
  const { provider, server, home } = at;
  const { page, r, sub } = await person(browser, home);
  provider.person = { sub };
  expect(await trip(page, 'connect', '/settings/account?open=ways')).toBe('/settings/account?open=ways');
  await r.post('/api/auth/logout');
  const wrong: Record<string, Partial<FakeProvider>> = {
    nonce: { spoil: (c) => ({ ...c, nonce: 'inny' }) },
    issuer: { spoil: (c) => ({ ...c, iss: 'https://example.com' }) },
    audience: { spoil: (c) => ({ ...c, aud: 'inna-aplikacja' }) },
    expired: { spoil: (c) => ({ ...c, iat: 1000, exp: 2000 }) },
    signature: { badSignature: true },
    state: { otherState: true },
  };
  for (const [what, how] of Object.entries(wrong)) {
    Object.assign(provider, { spoil: null, badSignature: false, otherState: false }, how);
    expect(await trip(page, 'sign-in'), what).toBe('/sign-in?problem=refused');
    expect(await signedIn(r), what).toBe(false);
  }
  Object.assign(provider, { spoil: null, badSignature: false, otherState: false });

  // Changed their mind there: said calmly.
  provider.person = null;
  expect(await trip(page, 'sign-in')).toBe('/sign-in?problem=cancelled');
  provider.person = { sub };

  // The return in another browser, and then a second time in the right one.
  const url = await start(r, 'sign-in');
  const back = (await r.get(url, { maxRedirects: 0 })).headers()['location']!;
  const other = await person(browser, home);
  await other.r.post('/api/auth/logout');
  await other.page.goto(back);
  expect(await signedIn(other.r)).toBe(false);
  await page.goto(back);
  expect(await signedIn(r)).toBe(true);
  await r.post('/api/auth/logout');
  await page.goto(back);
  expect(page.url()).toContain('problem=refused');
  expect(await signedIn(r)).toBe(false);

  // A trip that took too long.
  const late = await start(r, 'sign-in');
  await server.sql(`UPDATE sign_in_steps SET expires_at = now() - interval '1 second'`);
  await page.goto(late);
  expect(await signedIn(r)).toBe(false);

  // Only addresses of the app are taken after the return.
  expect(await trip(page, 'sign-in', '//example.com/x')).toMatch(/^\/(dashboard)?$/);
  expect(new URL(page.url()).hostname).toBe('localhost');
  expect(server.lines.join('\n')).toMatch(/provider refused: OAUTH_/);
});

test('one account of the provider belongs to one person, and a trip does only what it was for', async ({
  browser,
  at,
}) => {
  const { server, provider, home } = at;
  const [ola, jan] = [await person(browser, home), await person(browser, home)];
  provider.person = { sub: ola.sub, email: 'ola@provider.example' };
  await trip(ola.page, 'connect');
  // Connecting again changes nothing.
  await trip(ola.page, 'connect');
  expect(await trip(jan.page, 'connect', '/settings/account?open=ways')).toBe(
    '/settings/account?open=ways&problem=taken',
  );
  await expect(jan.page.getByText('jest już połączone z kontem innej osoby', { exact: false })).toBeVisible();
  const accounts = await (await ola.r.get('/api/auth/oidc')).json();
  expect(accounts).toMatchObject([{ shown: 'ola@provider.example' }]);
  expect(await (await jan.r.get('/api/auth/oidc')).json()).toEqual([]);
  expect((await jan.r.delete(`/api/auth/oidc/${accounts[0].id}`)).status()).toBe(404);

  // Another person at the provider proves nothing, and an old sign-in there neither.
  const fresh = async (p: typeof ola) => (await (await p.r.get('/api/auth/confirm')).json()).fresh;
  await server.sql('UPDATE sessions SET confirmed_at = NULL');
  for (const refused of [() => start(jan.r, 'connect'), () => start(ola.r, 'connect')])
    expect(await refused()).toBeUndefined();
  expect((await jan.r.delete(`/api/auth/oidc/${accounts[0].id}`)).status()).toBe(403);
  expect(await trip(jan.page, 'confirm')).toContain('problem=refused');
  expect(await fresh(jan)).toBe(false);
  provider.spoil = (c) => ({ ...c, auth_time: Number(c['auth_time']) - 3600 });
  expect(await trip(ola.page, 'confirm')).toContain('problem=refused');
  expect(await fresh(ola)).toBe(false);
  // One that does not say when is taken, as docs/sign-in.md warns.
  provider.spoil = ({ auth_time: _, ...c }) => c;
  await trip(ola.page, 'confirm');
  expect(await fresh(ola)).toBe(true);
  // A confirmation is not a sign-in: with the session closed meanwhile there is nothing to confirm.
  const url = await start(ola.r, 'confirm');
  await ola.r.post('/api/auth/logout');
  await ola.page.goto(url);
  expect(await signedIn(ola.r)).toBe(false);
});

test('two-step sign-in asks for the code after the return, before any session', async ({ browser, at }) => {
  const { server, provider, home } = at;
  const { page, id, r, sub } = await person(browser, home);
  provider.person = { sub };
  await trip(page, 'connect');
  const { secret } = await (await r.post('/api/auth/two-factor/setup')).json();
  await r.post('/api/auth/two-factor/enable', { data: { code: codeAt(secret, stepAt(Date.now()) - 1) } });
  await r.post('/api/auth/logout');
  expect(await trip(page, 'sign-in', '/settings/account')).toBe('/sign-in?step=code');
  expect(await sessions(server, id)).toEqual([]);
  expect(await signedIn(r)).toBe(false);
  await page.getByLabel('Kod').fill('000000');
  await page.getByRole('button', { name: 'Zaloguj się', exact: true }).click();
  await expect(page.getByText(/Nieprawidłowy kod|zły kod|kod/i).first()).toBeVisible();
  expect(await sessions(server, id)).toEqual([]);
  await page.getByLabel('Kod').fill(codeAt(secret, stepAt(Date.now())));
  await page.getByRole('button', { name: 'Zaloguj się', exact: true }).click();
  await expect(page).toHaveURL(/\/settings\/account$/);
  // The same step does not open a second session.
  await r.post('/api/auth/logout');
  expect((await r.post('/api/auth/oidc/code', { data: { code: '111111' } })).status()).toBe(401);
});

test('the provider may be down, and then the button says so and the password works', async ({ browser }) => {
  test.setTimeout(60_000);
  const provider = new FakeProvider();
  await provider.start();
  provider.secretIn = 'client_secret_post';
  const port = Number(new URL(provider.issuer).port);
  await provider.stop();
  const server = await ownServer('providerdown', settings(provider));
  const home = server.baseURL.replace('127.0.0.1', 'localhost');
  try {
    // Nobody asked for it at the start.
    expect(provider.asked).toEqual([]);
    const { page, email, r, sub } = await person(browser, home);
    await r.post('/api/auth/logout');
    await page.goto('/sign-in');
    await page.getByRole('button', { name: 'Zaloguj się przez Domowe konto' }).click();
    await expect(page.getByText('Domowe konto teraz nie odpowiada.', { exact: false })).toBeVisible();
    await page.getByLabel('E-mail').fill(email);
    await page.getByLabel('Hasło').fill(PASSWORD);
    await page.getByRole('button', { name: 'Zaloguj się', exact: true }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    // It is back: the next try works, without starting the app again. This one takes the secret in the body.
    await provider.start(port);
    provider.person = { sub };
    expect(await trip(page, 'connect')).toMatch(/^\/(dashboard)?$/);
    expect(await (await r.get('/api/auth/oidc')).json()).toHaveLength(1);

    await server.halt();
    const start = await server.refused({ OIDC_CLIENT_SECRET: '' });
    expect(start).toMatchObject({ code: 1, said: expect.stringContaining('Set OIDC_CLIENT_SECRET:') });
  } finally {
    await server.stop();
    await provider.stop();
  }
});
