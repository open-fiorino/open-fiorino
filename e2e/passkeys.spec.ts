import { type APIRequestContext, type Browser, expect, type Page, test as base } from '@playwright/test';
import { codeAt, stepAt } from '../apps/api/src/auth/totp';
import { noSidewaysScroll } from './helpers';
import { ownServer } from './own-server';
import { device } from './passkey';

const PASSWORD = 'correct-horse';
type Server = Awaited<ReturnType<typeof ownServer>>;

/** One server for the tests of a worker, opened at `localhost`: browsers allow no passkeys on an IP address. */
const test = base.extend<object, { server: Server }>({
  server: [
    async ({ browserName }, use, worker) => {
      const server = await ownServer(`passkeys_${browserName}_${worker.workerIndex}`, {
        SIGN_IN_METHODS: 'password,passkey',
        TRUST_PROXY: '1',
      });
      await use(server);
      await server.stop();
    },
    { scope: 'worker' },
  ],
});

const home = (server: Server) => server.baseURL.replace('127.0.0.1', 'localhost');
let people = 0;

/** A person with an account, in a browser of their own. */
async function person(browser: Browser, server: Server, options = {}) {
  const context = await browser.newContext({ baseURL: home(server), ...options });
  const page = await context.newPage();
  const email = `p${Date.now()}-${people++}@example.com`;
  const made = await page.request.post('/api/auth/register', {
    data: { email, password: PASSWORD, name: 'Ola' },
  });
  expect(made.ok()).toBe(true);
  return { page, email, id: (await made.json()).id as number, r: page.request };
}

/** Asks and answers from the page, so that the answer may be changed or sent again. */
const answer = (page: Page, url: string, kind: 'get' | 'create' = 'get') =>
  page.evaluate(
    async ([url, kind]) => {
      const options = await (await fetch(`/api/${url}/options`, { method: 'POST' })).json();
      const made =
        kind === 'get'
          ? await navigator.credentials.get({
              publicKey: PublicKeyCredential.parseRequestOptionsFromJSON(options),
            })
          : await navigator.credentials.create({
              publicKey: PublicKeyCredential.parseCreationOptionsFromJSON(options),
            });
      return (made as PublicKeyCredential).toJSON();
    },
    [url, kind] as const,
  );
const add = async (page: Page) => {
  const made = await page.request.post('/api/auth/passkeys', {
    data: { answer: await answer(page, 'auth/passkeys', 'create') },
  });
  expect(made.status()).toBe(201);
  return (await made.json()) as { id: number; name: string };
};
const signIn = (r: APIRequestContext, said: unknown) =>
  r.post('/api/auth/passkeys/sign-in', { data: { answer: said } });

test('a passkey is added, signs in, confirms, gets a name and goes away @phone', async ({
  browser,
  server,
  viewport,
}) => {
  const { page, id } = await person(browser, server, { viewport });
  const keys = await device(page);
  await page.goto('/settings/account');
  await page.getByRole('button', { name: 'Sposoby logowania' }).click();
  const card = page.locator('app-ways-card');
  // The password is the only way so far, so it cannot be taken away.
  await expect(card.getByText('Ustawione')).toBeVisible();
  await expect(card.getByRole('button', { name: 'Usuń hasło' })).toHaveCount(0);

  // Closing the window of the browser is not an error.
  await keys.off();
  await card.getByRole('button', { name: 'Dodaj klucz dostępu' }).click();
  await expect(card.getByRole('status')).toHaveText('Klucz nie został użyty. Możesz spróbować jeszcze raz.');
  await keys.on();
  await card.getByRole('button', { name: 'Dodaj klucz dostępu' }).click();
  await card.getByLabel('Nazwa klucza').fill('Telefon Oli');
  await card.getByRole('button', { name: 'Zapisz' }).click();
  await expect(card.getByText('Telefon Oli')).toBeVisible();
  await expect(card.getByText(/jeszcze nieużyty/)).toBeVisible();
  await noSidewaysScroll(page);
  // The device knows it has one already.
  await card.getByRole('button', { name: 'Dodaj klucz dostępu' }).click();
  await expect(card.getByText('To urządzenie ma już klucz do tego konta.')).toBeVisible();
  expect(await keys.keys()).toHaveLength(1);

  await page.request.post('/api/auth/logout');
  await page.goto('/sign-in?next=/settings/account');
  await noSidewaysScroll(page);
  await page.getByRole('button', { name: 'Zaloguj się kluczem dostępu' }).click();
  await expect(page).toHaveURL(/\/settings\/account$/);

  // It confirms as well, in the same window as the password.
  await server.sql('UPDATE sessions SET confirmed_at = NULL WHERE user_id = $1', [id]);
  await page.getByRole('button', { name: 'Sposoby logowania' }).click();
  const window = page.getByRole('dialog', { name: 'Potwierdź, że to Ty' });
  await expect(window.getByLabel('Hasło')).toBeVisible();
  await noSidewaysScroll(page);
  await window.getByRole('button', { name: 'Użyj klucza dostępu' }).click();
  await expect(card.getByText(/ostatnio użyty/)).toBeVisible();

  // With a passkey the password may go, and then no password lets in.
  await card.getByRole('button', { name: 'Usuń hasło' }).click();
  await expect(card.getByText('Nie masz hasła')).toBeVisible();
  const { email } = await (await page.request.get('/api/auth/me')).json();
  const byPassword = () => page.request.post('/api/auth/login', { data: { email, password: PASSWORD } });
  expect((await byPassword()).status()).toBe(401);
  // Now the key is the last way.
  await card.getByRole('button', { name: 'Usuń klucz: Telefon Oli' }).click();
  await expect(card.getByText('To ostatni sposób logowania na to konto. Najpierw dodaj inny.')).toBeVisible();
  await expect(card.getByText('Telefon Oli')).toBeVisible();
  // A password comes back in its own window.
  await card.getByRole('button', { name: 'Ustaw' }).click();
  await page.getByLabel('Nowe hasło').fill(PASSWORD);
  await page.getByRole('button', { name: 'Zmień hasło' }).click();
  await expect(page.getByText('Hasło zmienione', { exact: false })).toBeVisible();
  expect((await byPassword()).status()).toBe(200);

  await page.goto('/settings/account?open=ways');
  await card.getByRole('button', { name: 'Usuń klucz: Telefon Oli' }).click();
  await expect(card.getByText('Telefon Oli')).toHaveCount(0);
  await page.request.post('/api/auth/logout');
  await page.goto('/sign-in');
  await page.getByRole('button', { name: 'Zaloguj się kluczem dostępu' }).click();
  await expect(page.getByText('Nie udało się sprawdzić klucza dostępu.', { exact: false })).toBeVisible();
  const log = server.lines.join('\n');
  for (const event of [
    'passkey \\d+ added',
    'signed in with a passkey',
    'passkey \\d+ removed',
    'password removed',
  ])
    expect(log).toMatch(new RegExp(`person ${id}: ${event}`));
  expect(log).not.toContain(email);
});

test('a passkey stands for both steps, and a password still needs the code', async ({ browser, server }) => {
  const { page, email, r } = await person(browser, server);
  await device(page);
  await page.goto('/sign-in');
  await add(page);
  const { secret } = await (await r.post('/api/auth/two-factor/setup')).json();
  await r.post('/api/auth/two-factor/enable', { data: { code: codeAt(secret, stepAt(Date.now())) } });
  await r.post('/api/auth/logout');
  expect(await (await r.post('/api/auth/login', { data: { email, password: PASSWORD } })).json()).toEqual({
    twoFactor: true,
  });
  await page.goto('/sign-in');
  await page.getByRole('button', { name: 'Zaloguj się kluczem dostępu' }).click();
  await expect(page).not.toHaveURL(/sign-in/);
  expect((await (await r.get('/api/auth/me')).json()).twoFactor).toBe(true);
});

test('an answer works once, for its purpose, in its browser and for its person', async ({
  browser,
  server,
}) => {
  const ola = await person(browser, server);
  const keys = await device(ola.page);
  await ola.page.goto('/sign-in');
  await add(ola.page);
  const jan = await person(browser, server);
  await jan.page.goto('/sign-in');

  const said = await answer(ola.page, 'auth/passkeys/sign-in');
  // Another browser has the answer, but not what was asked.
  const refused = await signIn(jan.r, said);
  expect(refused.status()).toBe(401);
  const unknown = await signIn(jan.r, { ...said, id: 'AAAA', rawId: 'AAAA' });
  expect(await unknown.text()).toBe(await refused.text());
  expect((await signIn(ola.r, said)).status()).toBe(200);
  expect((await signIn(ola.r, said)).status()).toBe(401);

  // Made for confirming, sent to sign in, and the other way round.
  expect((await signIn(ola.r, await answer(ola.page, 'auth/passkeys/confirm'))).status()).toBe(401);
  const confirm = (r: APIRequestContext, answer: unknown) =>
    r.post('/api/auth/passkeys/confirm', { data: { answer } });
  expect((await confirm(ola.r, await answer(ola.page, 'auth/passkeys/sign-in'))).status()).toBe(403);
  // A key of one person proves nothing about another.
  await server.sql('UPDATE sessions SET confirmed_at = NULL WHERE user_id = $1', [jan.id]);
  await ola.page.context().clearCookies();
  await ola.page.context().addCookies(await jan.page.context().cookies());
  expect((await confirm(ola.r, await answer(ola.page, 'auth/passkeys/sign-in'))).status()).toBe(403);
  await jan.r.post('/api/auth/passkeys/confirm/options');
  expect((await confirm(jan.r, said)).status()).toBe(403);
  expect((await jan.r.post('/api/auth/passkeys/options')).status()).toBe(403);
  await ola.page.context().clearCookies();

  // An expired question, and a copy of the key made earlier.
  const late = await answer(ola.page, 'auth/passkeys/sign-in');
  await server.sql(`UPDATE sign_in_steps SET expires_at = now() - interval '1 second'`);
  expect((await signIn(ola.r, late)).status()).toBe(401);
  await keys.rewind();
  expect((await signIn(ola.r, await answer(ola.page, 'auth/passkeys/sign-in'))).status()).toBe(401);

  // An answer signed for another address.
  await server.sql(`UPDATE passkeys SET sign_count = 0 WHERE user_id = $1`, [ola.id]);
  const good = await answer(ola.page, 'auth/passkeys/sign-in');
  const data = JSON.parse(Buffer.from(good.response.clientDataJSON as string, 'base64url').toString());
  const clientDataJSON = Buffer.from(JSON.stringify({ ...data, origin: 'https://example.com' })).toString(
    'base64url',
  );
  expect((await signIn(ola.r, { ...good, response: { ...good.response, clientDataJSON } })).status()).toBe(
    401,
  );
  expect((await signIn(ola.r, await answer(ola.page, 'auth/passkeys/sign-in'))).status()).toBe(200);
});

test('of two removals at once one way stays, and a stranger removes nothing', async ({ browser, server }) => {
  const ola = await person(browser, server);
  await device(ola.page);
  await ola.page.goto('/sign-in');
  const { id } = await add(ola.page);
  const jan = await person(browser, server);
  expect(await (await jan.r.get('/api/auth/passkeys')).json()).toEqual([]);
  expect((await jan.r.delete(`/api/auth/passkeys/${id}`)).status()).toBe(404);
  expect((await jan.r.patch(`/api/auth/passkeys/${id}`, { data: { name: 'x' } })).status()).toBe(404);
  expect((await jan.r.post('/api/auth/passkeys', { data: { answer: {} } })).status()).toBe(400);

  // Each change needs a fresh proof.
  await server.sql('UPDATE sessions SET confirmed_at = NULL WHERE user_id = $1', [ola.id]);
  const said = { id: 'AAAA', rawId: 'AAAA', type: 'public-key', response: {}, clientExtensionResults: {} };
  for (const [method, path, data] of [
    ['POST', '/api/auth/passkeys/options', {}],
    ['POST', '/api/auth/passkeys', { answer: said }],
    ['DELETE', `/api/auth/passkeys/${id}`, {}],
    ['DELETE', '/api/auth/password', {}],
  ] as const) {
    const refused = await ola.r.fetch(path, { method, data });
    expect((await refused.json()).code, `${method} ${path}`).toBe('auth.confirm');
  }
  expect((await ola.r.post('/api/auth/confirm', { data: { password: PASSWORD } })).status()).toBe(204);

  const both = await Promise.all([
    ola.r.delete('/api/auth/password'),
    ola.r.delete(`/api/auth/passkeys/${id}`),
  ]);
  expect(both.map((r) => r.status()).sort()).toEqual([204, 409]);

  // The export says that there is a key, and nothing it could be known by.
  const file = await (await ola.r.get('/api/account/export')).json();
  const [key] = file.passkeys ?? file.tables?.passkeys ?? [];
  if (key) expect(Object.keys(key).sort()).toEqual(['created_at', 'host', 'id', 'name', 'used_at']);
  expect(JSON.stringify(file)).not.toMatch(/public_key|key_id|sign_in_steps/);
});

test('tries with a passkey share the limit of the address with the password', async ({ browser, server }) => {
  const r = (
    await browser.newContext({
      baseURL: home(server),
      extraHTTPHeaders: { 'X-Forwarded-For': '203.0.113.77' },
    })
  ).request;
  const wrong = { id: 'AAAA', rawId: 'AAAA', type: 'public-key', response: {}, clientExtensionResults: {} };
  for (let i = 0; i < 30; i++) expect(await (await signIn(r, wrong)).text()).toContain('Nie udało się');
  expect(await (await signIn(r, wrong)).text()).toContain('Za dużo nieudanych prób');
  const login = await r.post('/api/auth/login', { data: { email: 'nikt@example.com', password: 'x' } });
  expect(await login.text()).toContain('Za dużo nieudanych prób');
});

test('under another address, and in a browser without passkeys, there is no button', async ({
  browser,
  server,
}) => {
  const at = await (await browser.newContext({ baseURL: server.baseURL })).newPage();
  await at.goto('/sign-in');
  await expect(at.getByText('Klucze dostępu działają tylko pod adresem')).toBeVisible();
  await expect(at.getByRole('link', { name: home(server) })).toBeVisible();
  await expect(at.getByRole('button', { name: /klucz/ })).toHaveCount(0);

  const old = await (await browser.newContext({ baseURL: home(server) })).newPage();
  await old.addInitScript(() => Reflect.deleteProperty(globalThis, 'PublicKeyCredential'));
  await old.goto('/sign-in');
  await expect(old.getByRole('button', { name: 'Zaloguj się', exact: true }).last()).toBeVisible();
  await expect(old.getByRole('button', { name: /klucz/ })).toHaveCount(0);
});

test('the start stops over an address without passkeys, and over people a change would lock out', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const server = await ownServer('keyonly', { SIGN_IN_METHODS: 'password,passkey' });
  try {
    const { page, id, r } = await person(browser, server);
    await device(page);
    await page.goto('/sign-in');
    await add(page);
    const other = await person(browser, server);
    expect((await server.bilans('add-account', 'nowa@example.com', '--name', 'Nowa')).code).toBe(0);
    expect((await r.delete('/api/auth/password')).status()).toBe(204);
    await server.halt();

    for (const PUBLIC_URL of [
      'http://bilans.example.com',
      'https://192.168.1.20',
      'http://192.168.1.20:4400',
    ]) {
      const start = await server.refused({ PUBLIC_URL });
      expect(start, PUBLIC_URL).toMatchObject({ code: 1, said: expect.stringContaining('PUBLIC_URL is') });
    }
    // Another host: the key made for this one counts for nothing.
    const moved = await server.refused({ PUBLIC_URL: 'https://bilans.example.com' });
    expect(moved.code).toBe(1);
    expect(moved.said).toMatch(
      new RegExp(
        `nobody could sign in to 1 of the accounts: ${id}\\. They have only: passkey for another address`,
      ),
    );
    // The password off: only who has nothing else is named, and not the one waiting for the first link.
    const off = await server.refused({ SIGN_IN_METHODS: 'passkey' });
    expect(off.said).toContain(`1 of the accounts: ${other.id}. They have only: password.`);
    const listed = await server.bilans('accounts');
    expect(listed.out).toMatch(/owner\s+passkey\s+off/);
    expect(listed.out).toMatch(/nowa@example\.com.*none yet/);

    await server.resume({ SIGN_IN_METHODS: 'passkey', SIGN_IN_CUT_OFF: 'allow' });
    expect(server.lines.join('\n')).toContain(`as SIGN_IN_CUT_OFF allows: ${other.id}`);
    expect((await server.bilans('accounts')).out).toMatch(/password \(cut off\)/);
    // What is off is refused, not only hidden.
    const login = await other.r.post('/api/auth/login', { data: { email: other.email, password: PASSWORD } });
    expect(login.status()).toBe(403);
    await r.post('/api/auth/logout');
    await page.goto('/sign-in');
    await expect(page.getByLabel('Hasło')).toHaveCount(0);
    await page.getByRole('button', { name: 'Zaloguj się kluczem dostępu' }).click();
    await expect(page).not.toHaveURL(/sign-in/);
  } finally {
    await server.stop();
  }
});
