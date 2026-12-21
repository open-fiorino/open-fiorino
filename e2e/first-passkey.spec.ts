import { type Browser, expect, type Page, test } from '@playwright/test';
import { codeAt, stepAt } from '../apps/api/src/auth/totp';
import { noSidewaysScroll } from './helpers';
import { ownServer } from './own-server';
import { answer, device } from './passkey';

const PASSWORD = 'correct-horse';
type Server = Awaited<ReturnType<typeof ownServer>>;
const home = (server: Server) => server.baseURL.replace('127.0.0.1', 'localhost');

/** A browser with a device that makes passkeys. */
async function visitor(
  browser: Browser,
  server: Server,
  viewport?: { width: number; height: number } | null,
) {
  const page = await (await browser.newContext({ baseURL: home(server), viewport })).newPage();
  page.setDefaultTimeout(8000);
  const keys = await device(page);
  return { page, keys, r: page.request };
}
const me = async (page: Page) => (await page.request.get('/api/auth/me')).json();
const linkOf = async (server: Server, email: string) =>
  new URL((await server.bilans('link', email)).out.trim()).pathname;
const later = async (page: Page) => {
  const second = page.getByRole('dialog', { name: 'Dodaj drugi sposób logowania' });
  await expect(second).toBeVisible();
  await second.getByRole('button', { name: 'Nie teraz' }).click();
  await expect(second).toHaveCount(0);
};

for (const methods of ['password,passkey', 'passkey'])
  test(`four ways to start with a passkey alone, with ${methods} on @phone`, async ({
    browser,
    viewport,
  }) => {
    test.setTimeout(120_000);
    const alone = methods === 'passkey';
    const server = await ownServer(`first_${alone ? 'key' : 'both'}_${viewport!.width}`, {
      SIGN_IN_METHODS: methods,
    });
    /** Fills the form in and gives the finger; first the person changes their mind. */
    const start = async (
      { page, keys }: Awaited<ReturnType<typeof visitor>>,
      button: string,
      email?: string,
    ) => {
      await page.getByLabel('Imię').fill('Ewa');
      if (email) await page.getByLabel('E-mail').fill(email);
      await expect(page.getByLabel('Hasło')).toHaveCount(0);
      await expect(page.getByRole('button', { name: 'Ustaw hasło' })).toHaveCount(alone ? 0 : 1);
      await noSidewaysScroll(page);
      const people = await server.sql('SELECT 1 FROM users');
      await keys.off();
      await page.getByRole('button', { name: button, exact: true }).click();
      await expect(page.getByText('Klucz nie został użyty.', { exact: false })).toBeVisible();
      expect(await server.sql('SELECT 1 FROM users')).toHaveLength(people.length);
      await keys.on();
      await page.getByRole('button', { name: button, exact: true }).click();
    };
    try {
      const ola = await visitor(browser, server, viewport);
      await ola.page.goto('/');
      await start(ola, 'Załóż konto', 'ola@example.com');
      await expect(ola.page).toHaveURL(/\/start$/);
      // Said once.
      await later(ola.page);
      await ola.page.reload();
      await expect(ola.page.getByRole('heading').first()).toBeVisible();
      await expect(ola.page.getByRole('dialog')).toHaveCount(0);

      const { token } = await (
        await ola.r.post('/api/household/invites', { data: { email: 'jan@example.com', role: 'viewer' } })
      ).json();
      const jan = await visitor(browser, server, viewport);
      await jan.page.goto(`/invite/${token}`);
      await start(jan, 'Dołącz do domu');
      await later(jan.page);
      expect(await me(jan.page)).toMatchObject({
        email: 'jan@example.com',
        role: 'viewer',
        householdId: (await me(ola.page)).householdId,
      });
      // The link worked once.
      expect((await jan.r.get(`/api/auth/invite/${token}`)).status()).toBe(404);

      const app = await (await ola.r.post('/api/profile/invites')).json();
      const ewa = await visitor(browser, server, viewport);
      await ewa.page.goto(`/join/${app.token}`);
      await start(ewa, 'Załóż konto', 'ewa@example.com');
      await expect(ewa.page).toHaveURL(/\/start$/);
      await ewa.page.getByRole('button', { name: 'Dodaj teraz' }).click();
      await expect(ewa.page.getByRole('dialog', { name: 'Sposoby logowania' })).toBeVisible();

      // Ewa lost the device: the link adds a key on the new one, and the lost one goes.
      const again = await visitor(browser, server, viewport);
      await again.page.goto(await linkOf(server, 'ewa@example.com'));
      await expect(again.page.getByRole('heading', { name: 'Dodaj klucz dostępu' })).toBeVisible();
      await expect(again.page.getByLabel(/hasło/i)).toHaveCount(0);
      await again.page.getByLabel('Chrome, Linux, dodany').check();
      await noSidewaysScroll(again.page);
      await again.page.getByRole('button', { name: 'Dodaj klucz i wejdź' }).click();
      await expect(again.page).toHaveURL(/\/dashboard$/);
      expect(
        await server.sql(
          `SELECT 1 FROM passkeys k JOIN users u ON u.id = k.user_id WHERE email = 'ewa@example.com'`,
        ),
      ).toHaveLength(1);
      expect((await ewa.r.get('/api/auth/me')).status()).toBe(401);
      await again.r.post('/api/auth/logout');
      await again.page.goto('/sign-in');
      await again.page.getByRole('button', { name: 'Zaloguj się kluczem dostępu' }).click();
      await expect(again.page).toHaveURL(/\/dashboard$/);

      expect(await server.sql('SELECT 1 FROM users WHERE password_hash IS NOT NULL')).toEqual([]);
      const byPassword = await ewa.r.post('/api/auth/register', {
        data: { email: 'x@example.com', name: 'X', password: PASSWORD },
      });
      if (alone) expect((await byPassword.json()).code).toBe('auth.wayOff');
    } finally {
      await server.stop();
    }
  });

test('a door closed for a password is closed for a passkey, and nothing is used up by trying', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const server = await ownServer('doors', { SIGN_IN_METHODS: 'password,passkey', SIGNUP: 'first' });
  try {
    const [a, b] = [await visitor(browser, server), await visitor(browser, server)];
    await a.page.goto('/sign-in');
    await b.page.goto('/sign-in');
    const come = async (page: Page, door: object) =>
      page.request.post('/api/auth/passkeys/new', {
        data: { door, answer: await answer(page, 'auth/passkeys/new', 'create', { door }) },
      });

    // Two first accounts at once, each in its own way: one is made.
    const door = { kind: 'register', email: 'ola@example.com', name: 'Ola' };
    const ready = await answer(a.page, 'auth/passkeys/new', 'create', { door });
    const both = await Promise.all([
      a.r.post('/api/auth/passkeys/new', { data: { door, answer: ready } }),
      b.r.post('/api/auth/register', { data: { email: 'jan@example.com', name: 'Jan', password: PASSWORD } }),
    ]);
    expect(both.map((r) => r.status()).sort()).toEqual([201, 403]);
    expect(await server.sql('SELECT 1 FROM users')).toHaveLength(1);
    expect(await server.sql('SELECT 1 FROM households')).toHaveLength(1);
    const [{ email }] = await server.sql<{ email: string }>('SELECT email FROM users');
    const first = both[0].status() === 201 ? a : b;
    const other = first === a ? b : a;

    // Sign-up is closed now, also at the first step.
    const options = (d: object) => other.r.post('/api/auth/passkeys/new/options', { data: { door: d } });
    expect((await options({ ...door, email: 'nowa@example.com' })).status()).toBe(403);
    const invite = async (to: string) =>
      (await (await first.r.post('/api/household/invites', { data: { email: to, role: 'viewer' } })).json())
        .token as string;
    expect((await options({ kind: 'join', token: 'nie-ma', name: 'X' })).status()).toBe(404);

    // One door is asked about, another is opened: refused, and the invitation still works.
    const [one, two] = [await invite('ewa@example.com'), await invite('iga@example.com')];
    const said = await answer(other.page, 'auth/passkeys/new', 'create', {
      door: { kind: 'join', token: one, name: 'Ewa' },
    });
    const swapped = await other.r.post('/api/auth/passkeys/new', {
      data: { door: { kind: 'join', token: two, name: 'Ewa' }, answer: said },
    });
    expect(swapped.status()).toBe(403);
    expect((await come(other.page, { kind: 'join', token: one, name: 'Ewa' })).status()).toBe(201);
    expect((await options({ kind: 'join', token: one, name: 'Ewa' })).status()).toBe(404);
    // An e-mail with an account already.
    await server.sql(`UPDATE invites SET email = $1 WHERE used_at IS NULL`, [email]);
    expect((await options({ kind: 'join', token: two, name: 'Iga' })).status()).toBe(409);

    // A link of an account with two-step sign-in adds nothing without a code, and removes only own keys.
    const { secret } = await (await other.r.post('/api/auth/two-factor/setup')).json();
    await other.r.post('/api/auth/two-factor/enable', {
      data: { code: codeAt(secret, stepAt(Date.now()) - 1) },
    });
    const token = (await linkOf(server, 'ewa@example.com')).split('/').at(-1)!;
    const third = await visitor(browser, server);
    await third.page.goto('/sign-in');
    const start = (more: object) =>
      third.r.post('/api/auth/passkeys/new/options', { data: { door: { kind: 'access', token, ...more } } });
    expect((await start({})).status()).toBe(400);
    expect((await start({ code: '000000' })).status()).toBe(403);
    const [{ id: foreign }] = await server.sql<{ id: string }>(
      `INSERT INTO passkeys (user_id, key_id, public_key, sign_count, host, name)
       SELECT id, 'obcy', '\\x00', 0, 'localhost', 'Obcy' FROM users WHERE email = $1 RETURNING id`,
      [email],
    );
    const shown = await (await third.r.get(`/api/auth/access/${token}`)).json();
    expect(shown.passkeys.map((k: { name: string }) => k.name)).toEqual(['Chrome, Linux']);
    const entered = await come(third.page, {
      kind: 'access',
      token,
      code: codeAt(secret, stepAt(Date.now())),
      remove: [Number(foreign), shown.passkeys[0].id],
    });
    expect(entered.status()).toBe(201);
    expect(await server.sql(`SELECT 1 FROM passkeys WHERE key_id = 'obcy'`)).toHaveLength(1);
    expect(await (await third.r.get('/api/auth/passkeys')).json()).toHaveLength(1);
    expect((await start({ code: '000000' })).status()).toBe(404);
    expect(server.lines.join('\n')).toMatch(/passkey set with a one-time link/);
  } finally {
    await server.stop();
  }
});

test('a password can be chosen instead, and a browser without passkeys gets it at once @phone', async ({
  browser,
  viewport,
}) => {
  const server = await ownServer(`instead_${viewport!.width}`, { SIGN_IN_METHODS: 'password,passkey' });
  try {
    const { page } = await visitor(browser, server, viewport);
    await page.goto('/');
    await page.getByLabel('Imię').fill('Ola');
    await page.getByLabel('E-mail').fill('ola@example.com');
    await page.getByRole('button', { name: 'Ustaw hasło' }).click();
    await page.getByLabel('Hasło').fill(PASSWORD);
    // What was typed stays when the way changes.
    await expect(page.getByLabel('Imię')).toHaveValue('Ola');
    await page.getByRole('button', { name: 'Załóż konto', exact: true }).click();
    await expect(page).toHaveURL(/\/start$/);
    await expect(page.getByRole('dialog')).toHaveCount(0);

    const at = await (await browser.newContext({ baseURL: server.baseURL })).newPage();
    await at.goto('/sign-in');
    await at.getByText('Nowe konto', { exact: true }).click();
    await expect(at.getByLabel('Hasło')).toBeVisible();
    await expect(at.getByRole('button', { name: /klucz/ })).toHaveCount(0);
  } finally {
    await server.stop();
  }
});
