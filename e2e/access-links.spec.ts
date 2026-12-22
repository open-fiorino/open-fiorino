import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { codeAt, stepAt } from '../apps/api/src/auth/totp';
import { apiToken, mcp, noSidewaysScroll } from './helpers';
import { ownServer } from './own-server';

const PASSWORD = 'correct-horse';
const NEXT = 'zielony-rower-7';
type Server = Awaited<ReturnType<typeof ownServer>>;

const register = async (r: APIRequestContext, name: string) => {
  const email = `${name.toLowerCase()}@example.com`;
  const made = await r.post('/api/auth/register', { data: { email, password: PASSWORD, name } });
  expect(made.ok()).toBe(true);
  return { email, id: (await made.json()).id as number };
};
const signIn = async (r: APIRequestContext, email: string, password: string, code?: string) =>
  (await r.post('/api/auth/login', { data: { email, password, code } })).status();
/** The link the command printed; everything else goes beside it. */
const linkOf = (made: Awaited<ReturnType<Server['openfiorino']>>) => {
  expect(made.code, made.err).toBe(0);
  const url = new URL(made.out.trim());
  expect(made.out).toMatch(/^http:\/\/localhost:\d+\/access\/[\w-]{32}\n$/);
  return { path: url.pathname, token: url.pathname.split('/').at(-1)! };
};
const use = (r: APIRequestContext, token: string, more: object = {}) =>
  r.post('/api/auth/access', { data: { token, password: NEXT, ...more } });

test('a forgotten password: a link from the command, a new password, and everything from before ends @phone', async ({
  page,
  playwright,
  browser,
}) => {
  test.setTimeout(90_000);
  const server = await ownServer('links');
  const at = (path: string) => server.baseURL + path;
  const old = await playwright.request.newContext({ baseURL: server.baseURL });
  try {
    const { email, id } = await register(old, 'Ola');
    const token = await apiToken(old);
    const { path } = linkOf(await server.openfiorino('link', email));
    const text = (p: Page) => p.locator('main');

    // Opened twice, as by a messenger that previews it.
    await page.goto(at(path));
    await page.goto(at(path));
    await expect(page.getByRole('heading', { name: 'Ustaw nowe hasło' })).toBeVisible();
    await expect(text(page)).toContainText('o•••@e•••.com');
    await expect(text(page)).not.toContainText(email);
    await noSidewaysScroll(page);
    await page.getByLabel('Nowe hasło').fill('ola@example.com');
    await page.getByRole('button', { name: 'Zapisz i wejdź' }).click();
    await expect(page.getByText(/łatwo odgadnąć|zgadnąć/)).toBeVisible();
    await page.getByLabel('Nowe hasło').fill(NEXT);
    await page.getByRole('button', { name: 'Zapisz i wejdź' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);

    expect((await old.get('/api/auth/me')).status()).toBe(401);
    await expect(mcp(server.baseURL, token)).rejects.toThrow();
    expect(await signIn(old, email, PASSWORD)).toBe(401);
    expect(await signIn(old, email, NEXT)).toBe(200);

    // Used, made up, replaced and past its time: the same page.
    const other = await browser.newPage();
    const page404 = async (link: string) => {
      await other.goto(at(link));
      await expect(other.getByRole('heading', { name: 'Ten link już nie działa' })).toBeVisible();
      return text(other).innerText();
    };
    const pages = [await page404(path), await page404('/access/nie-ma')];
    const first = linkOf(await server.openfiorino('link', email));
    const second = linkOf(await server.openfiorino('link', email));
    pages.push(await page404(first.path));
    await server.sql(`UPDATE access_links SET expires_at = now() - interval '1 second'`);
    pages.push(await page404(second.path));
    expect(new Set(pages).size).toBe(1);
    const answers = await Promise.all([first, second].map(async (l) => (await use(old, l.token)).json()));
    expect(answers[0]).toEqual(answers[1]);
    await other.close();

    // Nothing to read in the database, the log or the export.
    const third = linkOf(await server.openfiorino('link', email));
    const [row] = await server.sql<{ hash: string }>('SELECT token_hash AS hash FROM access_links');
    expect(row!.hash).not.toContain(third.token);
    expect(server.lines.join('\n')).not.toMatch(new RegExp(`${third.token}|${row!.hash}`));
    expect(server.lines.join('\n')).toContain(`person ${id}: password set with a one-time link`);
    const file = await (await old.get('/api/account/export')).text();
    expect(file).not.toMatch(new RegExp(`access_links|${row!.hash}`));

    // Two uses at once let one through.
    const both = await Promise.all([1, 2, 3].map(() => use(old, third.token)));
    expect(both.map((r) => r.status()).sort()).toEqual([200, 404, 404]);
  } finally {
    await server.stop();
  }
});

test('with two-step sign-in the link needs a code, and a wrong one leaves it as it was', async ({
  page,
  playwright,
}) => {
  const server = await ownServer('linkcode');
  const r = await playwright.request.newContext({ baseURL: server.baseURL });
  try {
    const { email } = await register(r, 'Ola');
    const { secret } = await (await r.post('/api/auth/two-factor/setup')).json();
    const step = stepAt(Date.now());
    await r.post('/api/auth/two-factor/enable', { data: { code: codeAt(secret, step) } });
    const { path, token } = linkOf(await server.openfiorino('link', email));
    const without = await use(r, token);
    expect(without.status()).toBe(400);
    expect((await without.json()).fields.code).toBeTruthy();
    expect((await use(r, token, { code: '000000' })).status()).toBe(403);
    expect(await signIn(r, email, NEXT)).toBe(401);
    expect((await r.get('/api/auth/me')).ok()).toBe(true);

    await page.goto(server.baseURL + path);
    await page.getByLabel('Nowe hasło').fill(NEXT);
    await page.getByLabel('Kod z aplikacji').fill(codeAt(secret, step + 1));
    await page.getByRole('button', { name: 'Zapisz i wejdź' }).click();
    await expect(page).toHaveURL(/\/dashboard$/);
    expect((await r.get('/api/auth/me')).status()).toBe(401);

    // Five wrong codes wait a minute, as at the sign-in.
    const again = linkOf(await server.openfiorino('link', email));
    for (let i = 0; i < 5; i++) await use(r, again.token, { code: '111111' });
    expect((await (await use(r, again.token, { code: '111111' })).json()).message).toMatch(/Za dużo/);
  } finally {
    await server.stop();
  }
});

test('an added account signs in only after its link, also with sign-up closed; withdrawn access gets none', async ({
  page,
  playwright,
}) => {
  const server = await ownServer('added', {
    SIGNUP: 'closed',
    PUBLIC_URL: 'https://openfiorino.example.com',
  });
  const r = await playwright.request.newContext({ baseURL: server.baseURL });
  try {
    const made = await server.openfiorino('add-account', 'Jan@example.com', '--name', 'Jan');
    expect(made).toMatchObject({ code: 0 });
    expect(made.out).toMatch(/^https:\/\/openfiorino\.example\.com\/access\/[\w-]{32}\n$/);
    const path = new URL(made.out.trim()).pathname;
    // Without a password no password fits, and the answer is the one for an unknown account.
    const answer = async (email: string, password: string) =>
      (await r.post('/api/auth/login', { data: { email, password } })).text();
    expect(await answer('jan@example.com', 'unknown-user')).toBe(await answer('nikt@example.com', 'x'));

    expect(await server.openfiorino('add-account', 'jan@example.com', '--name', 'Drugi')).toMatchObject({
      code: 1,
      out: '',
      err: expect.stringContaining('already an account'),
    });
    expect((await server.openfiorino('add-account', 'jan', '--name', 'Jan')).code).toBe(2);
    expect((await server.openfiorino('add-account', 'ewa@example.com')).err).toContain('--name');
    expect(await server.sql('SELECT 1 FROM users')).toHaveLength(1);
    expect(await server.sql('SELECT 1 FROM households')).toHaveLength(1);

    await page.goto(server.baseURL + path);
    await expect(page.getByRole('heading', { name: 'Ustaw hasło' })).toBeVisible();
    await page.getByLabel('Nowe hasło').fill(NEXT);
    await page.getByRole('button', { name: 'Zapisz i wejdź' }).click();
    await expect(page).toHaveURL(/\/start$/);
    expect(await signIn(r, 'jan@example.com', NEXT)).toBe(200);

    const before = new URL((await server.openfiorino('link', 'jan@example.com')).out.trim()).pathname;
    await server.sql('UPDATE users SET disabled_at = now()');
    expect((await r.get(`/api/auth${before}`)).status()).toBe(404);
    expect((await use(r, before.split('/').at(-1)!)).status()).toBe(404);
    expect(await server.openfiorino('link', 'jan@example.com')).toMatchObject({
      code: 1,
      out: '',
      err: expect.stringContaining('was withdrawn'),
    });
  } finally {
    await server.stop();
  }
});
