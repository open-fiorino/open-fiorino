import { type APIRequestContext, type Browser, expect, type Page, test } from '@playwright/test';
import { codeAt, stepAt } from '../apps/api/src/auth/totp';
import { FakeProvider } from '../apps/api/src/testing/oidc-provider';
import { noSidewaysScroll } from './helpers';
import { ownServer } from './own-server';

const PASSWORD = 'correct-horse';
type Server = Awaited<ReturnType<typeof ownServer>>;

async function withProvider(
  label: string,
  env: Record<string, string>,
  work: (at: { server: Server; provider: FakeProvider; home: string }) => Promise<void>,
) {
  const provider = new FakeProvider();
  await provider.start();
  const server = await ownServer(label, {
    SIGN_IN_METHODS: 'password,oidc',
    OIDC_ISSUER: provider.issuer,
    OIDC_CLIENT_ID: provider.clientId,
    OIDC_CLIENT_SECRET: provider.clientSecret,
    OIDC_NAME: 'Domowe konto',
    ...env,
  });
  try {
    await work({ server, provider, home: server.baseURL.replace('127.0.0.1', 'localhost') });
  } finally {
    await server.stop();
    await provider.stop();
  }
}
const visitor = async (
  browser: Browser,
  home: string,
  viewport?: { width: number; height: number } | null,
) => {
  const page = await (await browser.newContext({ baseURL: home, viewport })).newPage();
  page.setDefaultTimeout(8000);
  return page;
};
const me = async (page: Page) => (await page.request.get('/api/auth/me')).json();
const token = async (r: APIRequestContext, email: string) =>
  (await (await r.post('/api/household/invites', { data: { email, role: 'viewer' } })).json())
    .token as string;
const linkOf = async (server: Server, email: string) =>
  new URL((await server.bilans('link', email)).out.trim()).pathname;
const count = async (server: Server, table: string) => (await server.sql(`SELECT 1 FROM ${table}`)).length;
const USE = { name: 'Użyj konta Domowe konto' };

for (const methods of ['password,oidc', 'oidc'])
  test(`four ways to start with the provider, with ${methods} on @phone`, async ({ browser, viewport }) => {
    test.setTimeout(90_000);
    const alone = methods === 'oidc';
    const label = `oidcfirst_${alone ? 'only' : 'both'}_${viewport!.width}`;
    await withProvider(
      label,
      { SIGN_IN_METHODS: methods, SIGNUP: 'first' },
      async ({ server, provider, home }) => {
        const noPassword = async (page: Page) => {
          await expect(page.getByLabel(/hasło/i)).toHaveCount(0);
          await noSidewaysScroll(page);
        };
        // The first account of the server.
        const ola = await visitor(browser, home, viewport);
        provider.person = { sub: 'ola', email: 'ola@provider.example', name: 'Ola Nowak' };
        await ola.goto('/');
        if (alone) await noPassword(ola);
        await ola.getByRole('button', USE).click();
        await expect(ola).toHaveURL(/\/sign-in\?step=new$/);
        // What the provider said may be changed before anything is made.
        await expect(ola.getByLabel('Imię')).toHaveValue('Ola Nowak');
        await expect(ola.getByLabel('E-mail')).toHaveValue('ola@provider.example');
        await expect(
          ola.getByText('zalogujesz się przez Domowe konto (ola@provider.example)', { exact: false }),
        ).toBeVisible();
        await noPassword(ola);
        expect(await count(server, 'users')).toBe(0);
        await ola.getByLabel('Imię').fill('Ola');
        await ola.getByLabel('E-mail').fill('ola@example.com');
        await ola.getByRole('button', { name: 'Załóż konto', exact: true }).click();
        await expect(ola).toHaveURL(/\/start$/);
        expect(await me(ola)).toMatchObject({ name: 'Ola', email: 'ola@example.com' });

        // A home: the page says who invites and what for, before the trip and after it.
        const invite = await token(ola.request, 'jan@example.com');
        const jan = await visitor(browser, home, viewport);
        provider.person = { sub: 'jan', email: 'inny@provider.example', name: 'Jan' };
        await jan.goto(`/invite/${invite}`);
        const why = jan.getByRole('heading', { name: 'Ola zaprasza Cię do wspólnego domu' });
        await expect(why).toBeVisible();
        if (alone) await noPassword(jan);
        await jan.getByRole('button', USE).click();
        await expect(jan).toHaveURL(new RegExp(`/invite/${invite}\\?step=new$`));
        await expect(why).toBeVisible();
        await expect(jan.getByLabel('E-mail')).toHaveCount(0);
        await noPassword(jan);
        await jan.getByRole('button', { name: 'Dołącz do domu' }).click();
        await expect(jan).toHaveURL(/\/dashboard$/);
        // The e-mail is the one of the invitation.
        expect(await me(jan)).toMatchObject({
          email: 'jan@example.com',
          role: 'viewer',
          householdId: (await me(ola)).householdId,
        });

        // The app.
        const app = (await (await ola.request.post('/api/profile/invites')).json()).token as string;
        const ewa = await visitor(browser, home, viewport);
        provider.person = { sub: 'ewa', email: 'ewa@example.com', name: 'Ewa' };
        await ewa.goto(`/join/${app}`);
        await ewa.getByRole('button', USE).click();
        await expect(ewa.getByLabel('E-mail')).toHaveValue('ewa@example.com');
        await ewa.getByRole('button', { name: 'Załóż konto', exact: true }).click();
        await expect(ewa).toHaveURL(/\/start$/);

        // A one-time link: the account is known, so there is nothing to fill in.
        expect((await server.bilans('add-account', 'iga@example.com', '--name', 'Iga')).code).toBe(0);
        const iga = await visitor(browser, home, viewport);
        provider.person = { sub: 'iga', email: 'cokolwiek@provider.example' };
        await iga.goto(await linkOf(server, 'iga@example.com'));
        if (alone) await noPassword(iga);
        await iga.getByRole('button', { name: 'Wejdź przez Domowe konto' }).click();
        await expect(iga).toHaveURL(/\/start$/);
        expect(await me(iga)).toMatchObject({ email: 'iga@example.com', name: 'Iga' });

        // Everybody signs in with what they started with, and nobody has a password.
        await iga.request.post('/api/auth/logout');
        await iga.goto('/sign-in');
        if (alone) await noPassword(iga);
        await iga.getByRole('button', { name: 'Zaloguj się przez Domowe konto' }).click();
        await expect(iga).toHaveURL(/\/(dashboard)?$/);
        expect(await server.sql('SELECT 1 FROM users WHERE password_hash IS NOT NULL')).toEqual([]);
        // Nothing of the links is left to read.
        expect(
          await server.sql('SELECT 1 FROM sign_in_steps WHERE data::text LIKE $1', [`%${invite}%`]),
        ).toEqual([]);
        expect(server.lines.join('\n')).not.toMatch(/provider\.example|example\.com/);
      },
    );
  });

test('a stranger from the provider gets no account where sign-up is closed', async ({ browser }) => {
  test.setTimeout(60_000);
  await withProvider('oidcclosed', { SIGNUP: 'first' }, async ({ server, provider, home }) => {
    const page = await visitor(browser, home);
    const start = (door: object) => page.request.post('/api/auth/oidc/new/options', { data: { door } });
    await page.request.post('/api/auth/register', {
      data: { email: 'ola@example.com', password: PASSWORD, name: 'Ola' },
    });
    await page.request.post('/api/auth/logout');
    for (const SIGNUP of ['first', 'closed']) {
      await server.halt();
      await server.resume({ SIGNUP });
      provider.person = { sub: 'obcy', email: 'obcy@example.com' };
      expect((await (await start({ kind: 'register' })).json()).code).toBe('auth.signupClosed');
      expect((await start({ kind: 'register', invite: 'nie-ma' })).status()).toBe(404);
      expect((await start({ kind: 'join', token: 'nie-ma' })).status()).toBe(404);
      await page.goto('/sign-in');
      await page.getByRole('button', { name: 'Zaloguj się przez Domowe konto' }).click();
      await expect(page.getByText('nie jest połączone z żadnym kontem', { exact: false })).toBeVisible();
      expect(await count(server, 'users')).toBe(1);
    }
  });
});

test('nothing is made or used up until the form is accepted, and then once', async ({ browser }) => {
  test.setTimeout(90_000);
  await withProvider('oidconce', {}, async ({ server, provider, home }) => {
    const ola = await visitor(browser, home);
    await ola.request.post('/api/auth/register', {
      data: { email: 'ola@example.com', password: PASSWORD, name: 'Ola' },
    });
    const people = await count(server, 'users');

    // An e-mail that has an account: said what to do, and joined to nothing.
    const jan = await visitor(browser, home);
    provider.person = { sub: 'jan', email: 'ola@example.com', name: 'Jan' };
    await jan.goto('/sign-in');
    await jan.getByText('Nowe konto', { exact: true }).click();
    await jan.getByRole('button', USE).click();
    await jan.getByRole('button', { name: 'Załóż konto', exact: true }).click();
    await expect(
      jan.getByText('Zaloguj się jak dotąd i połącz Domowe konto', { exact: false }),
    ).toBeVisible();
    expect(await count(server, 'users')).toBe(people);
    expect(await count(server, 'provider_accounts')).toBe(0);

    // Left at the form, and with a mind changed at the provider: the invitation still works.
    const invite = await token(ola.request, 'ewa@example.com');
    const ewa = await visitor(browser, home);
    provider.person = { sub: 'ewa', name: 'Ewa' };
    await ewa.goto(`/invite/${invite}`);
    await ewa.getByRole('button', USE).click();
    await expect(ewa.getByLabel('Imię')).toHaveValue('Ewa');
    provider.person = null;
    await ewa.goto(`/invite/${invite}`);
    await ewa.getByRole('button', USE).click();
    await expect(ewa.getByText('Logowanie przez Domowe konto zostało przerwane.')).toBeVisible();
    expect(await count(server, 'users')).toBe(people);

    // Two people at the form with one invitation: one gets in.
    const other = await visitor(browser, home);
    for (const [page, sub] of [
      [ewa, 'ewa'],
      [other, 'inna'],
    ] as const) {
      provider.person = { sub, name: sub };
      await page.goto(`/invite/${invite}`);
      await page.getByRole('button', USE).click();
      await expect(page.getByLabel('Imię')).toHaveValue(sub);
    }
    const both = await Promise.all(
      [ewa, other].map((p) => p.request.post('/api/auth/oidc/new', { data: { name: 'Ewa' } })),
    );
    expect(both.map((r) => r.status()).sort()).toEqual([201, 404]);
    expect(await count(server, 'users')).toBe(people + 1);
    expect(await count(server, 'provider_accounts')).toBe(1);

    // Whoever is connected already is told to sign in, not given a second account.
    provider.person = { sub: both[0]!.ok() ? 'ewa' : 'inna' };
    const again = await visitor(browser, home);
    await again.goto('/sign-in');
    await again.getByText('Nowe konto', { exact: true }).click();
    await again.getByRole('button', USE).click();
    await expect(again.getByText('jest już połączone z kontem w Bilansie', { exact: false })).toBeVisible();
    // The form alone, without a trip, makes nothing.
    expect(
      (
        await again.request.post('/api/auth/oidc/new', { data: { name: 'X', email: 'x@example.com' } })
      ).status(),
    ).toBe(401);
    expect(await count(server, 'users')).toBe(people + 1);
  });
});

test('a one-time link connects only its own account, after the code of two-step sign-in', async ({
  browser,
}) => {
  test.setTimeout(60_000);
  await withProvider(
    'oidclink',
    { SIGN_IN_METHODS: 'password,passkey,oidc' },
    async ({ server, provider, home }) => {
      const [ola, jan] = [await visitor(browser, home), await visitor(browser, home)];
      for (const [page, name] of [
        [ola, 'ola'],
        [jan, 'jan'],
      ] as const)
        await page.request.post('/api/auth/register', {
          data: { email: `${name}@example.com`, password: PASSWORD, name },
        });
      const { secret } = await (await ola.request.post('/api/auth/two-factor/setup')).json();
      await ola.request.post('/api/auth/two-factor/enable', {
        data: { code: codeAt(secret, stepAt(Date.now()) - 1) },
      });
      const keys = await server.sql<{ id: string; name: string }>(
        `INSERT INTO passkeys (user_id, key_id, public_key, sign_count, host, name)
       SELECT id, email, '\\x00', 0, 'localhost', name FROM users ORDER BY name RETURNING id, name`,
      );
      const remove = keys.map((k) => Number(k.id));

      // Jan's account at the provider is taken already.
      provider.person = { sub: 'jan' };
      const { url } = await (await jan.request.post('/api/auth/oidc/connect', { data: {} })).json();
      await jan.goto(url);
      const page = await visitor(browser, home);
      const path = await linkOf(server, 'ola@example.com');
      const link = path.split('/').at(-1)!;
      const start = (more: object) =>
        page.request.post('/api/auth/oidc/new/options', {
          data: { door: { kind: 'access', token: link, ...more } },
        });
      expect((await start({})).status()).toBe(400);
      expect((await start({ code: '000000' })).status()).toBe(403);
      await page.goto(path);
      await page.getByLabel('Kod').fill(codeAt(secret, stepAt(Date.now())));
      await page.getByRole('button', { name: 'Wejdź przez Domowe konto' }).click();
      await expect(page.getByText('jest już połączone z kontem innej osoby', { exact: false })).toBeVisible();
      expect((await page.request.get('/api/auth/me')).status()).toBe(401);

      // The link was not used up. A backup of the clock: the next code comes in half a minute, so the last one is forgotten.
      await server.sql('UPDATE users SET totp_last_step = NULL');
      provider.person = { sub: 'ola' };
      const { url: go } = await (await start({ code: codeAt(secret, stepAt(Date.now())), remove })).json();
      await page.goto(go);
      expect(await me(page)).toMatchObject({ email: 'ola@example.com' });
      expect((await ola.request.get('/api/auth/me')).status()).toBe(401);
      // Only the keys of the account of the link went.
      expect((await server.sql<{ name: string }>('SELECT name FROM passkeys')).map((k) => k.name)).toEqual([
        'jan',
      ]);
      expect((await start({})).status()).toBe(404);
    },
  );
});
