import { randomBytes, scryptSync } from 'node:crypto';
import { type APIRequestContext, type Browser, expect, type Page, request, test } from '@playwright/test';
import { apiToken, mcp, noSidewaysScroll, signUp, sql } from './helpers';
import { ownServer } from './own-server';

/** Passwords, limits of tries, sessions and tokens; what needs other settings runs on a server of its own. */

const PASSWORD = 'correct-horse';
const from = (address: string) => ({ headers: { 'X-Forwarded-For': address } });
const login = (r: APIRequestContext, email: string, password: string, address = '192.0.2.1') =>
  r.post('/api/auth/login', { data: { email, password }, ...from(address) });
const register = (r: APIRequestContext, email: string, password = PASSWORD) =>
  r.post('/api/auth/register', { data: { email, password, name: 'Ola' } });

test('five wrong passwords block only the address they came from', async () => {
  const server = await ownServer('proxy', { TRUST_PROXY: '1' });
  const guest = await request.newContext({ baseURL: server.baseURL });
  try {
    expect((await register(guest, 'ola@example.com')).status()).toBe(201);
    for (let i = 0; i < 5; i++) await login(guest, 'ola@example.com', 'wrong-horse');
    const blocked = await login(guest, 'ola@example.com', PASSWORD);
    expect(blocked.status()).toBe(401);
    expect((await blocked.json()).message).toContain('Za dużo');
    expect((await login(guest, 'ola@example.com', PASSWORD, '192.0.2.2')).status()).toBe(200);
  } finally {
    await guest.dispose();
    await server.stop();
  }
});

test('without a trusted proxy a changed header does not lift the block, and one address makes few accounts', async () => {
  const server = await ownServer('limits', { NEW_ACCOUNTS_PER_HOUR: '3' });
  const guest = await request.newContext({ baseURL: server.baseURL });
  try {
    expect((await register(guest, 'ola@example.com')).status()).toBe(201);
    for (let i = 0; i < 5; i++) await login(guest, 'ola@example.com', 'wrong-horse', `192.0.2.${i}`);
    const blocked = await login(guest, 'ola@example.com', PASSWORD, '198.51.100.9');
    expect(blocked.status()).toBe(401);
    expect((await blocked.json()).message).toContain('Za dużo');

    for (const name of ['jan', 'ewa'])
      expect((await register(guest, `${name}@example.com`)).status()).toBe(201);
    const over = await register(guest, 'nowa@example.com');
    expect(over.status()).toBe(429);
    expect((await over.json()).message).toMatch(/Spróbuj ponownie za 60 minut\./);
    expect(await server.sql('SELECT 1 FROM users')).toHaveLength(3);

    // Invitations have a limit of their own.
    const open = async () => (await guest.get('/api/auth/invite/nie-ma')).status();
    for (let i = 0; i < 9; i++) expect(await open()).toBe(404);
    expect(await open()).toBe(429);
  } finally {
    await guest.dispose();
    await server.stop();
  }
});

test('of ten sign-ups at once on an empty server one makes the first account', async () => {
  const server = await ownServer('first', { SIGNUP: 'first', NEW_ACCOUNTS_PER_HOUR: '100' });
  const guests = await Promise.all(
    Array.from({ length: 10 }, () => request.newContext({ baseURL: server.baseURL })),
  );
  try {
    const answers = await Promise.all(guests.map((g, i) => register(g, `osoba${i}@example.com`)));
    expect(answers.map((r) => r.status()).sort()).toEqual([201, ...Array(9).fill(403)]);
    expect(await server.sql('SELECT 1 FROM users')).toHaveLength(1);
    expect(await server.sql('SELECT 1 FROM households')).toHaveLength(1);
  } finally {
    for (const g of guests) await g.dispose();
    await server.stop();
  }
});

test('the log tells who signed in and whose access changed, without e-mails or secrets', async () => {
  const server = await ownServer('journal');
  const [ola, jan] = await Promise.all([1, 2].map(() => request.newContext({ baseURL: server.baseURL })));
  try {
    const { id } = await (await register(ola!, 'ola@example.com')).json();
    await login(ola!, 'ola@example.com', 'wrong-horse');
    await login(ola!, 'ola@example.com', PASSWORD);
    const { token } = await (
      await ola!.post('/api/household/invites', { data: { email: 'jan@example.com', role: 'viewer' } })
    ).json();
    const joined = await jan!.post('/api/auth/join', { data: { token, name: 'Jan', password: PASSWORD } });
    const janId = (await joined.json()).id;
    await ola!.patch(`/api/household/members/${janId}`, { data: { role: 'importer' } });
    await ola!.post(`/api/household/members/${janId}/revoke`);
    await ola!.post(`/api/household/members/${janId}/restore`);
    const access = () =>
      server.lines.filter((l) => l.includes('[Access]')).map((l) => l.split('[Access] ')[1]);
    await expect
      .poll(access)
      .toEqual([
        `person ${id}: account created`,
        `person ${id}: sign-in failed: wrong password`,
        `person ${id}: signed in`,
        `person ${janId}: account created from an invitation`,
        `person ${janId}: role changed from viewer to importer (by person ${id})`,
        `person ${janId}: access withdrawn (by person ${id})`,
        `person ${janId}: access given back (by person ${id})`,
      ]);
    expect(server.lines.join('\n')).not.toMatch(/example\.com|horse/);
    expect(server.lines.join('\n')).not.toContain(token);
  } finally {
    for (const c of [ola!, jan!]) await c.dispose();
    await server.stop();
  }
});

test('an old hash and a short old password still sign in, and the hash gets the new cost', async ({
  request,
}) => {
  const email = `old-${Date.now()}@example.com`;
  await register(request, email);
  const salt = randomBytes(16);
  const old = `${salt.toString('hex')}:${scryptSync('krótkie', salt, 64).toString('hex')}`;
  await sql('UPDATE users SET password_hash = $2 WHERE email = $1', [email, old]);
  expect((await login(request, email, 'krótkie')).status()).toBe(200);
  const [row] = await sql<{ password_hash: string }>('SELECT password_hash FROM users WHERE email = $1', [
    email,
  ]);
  expect(row.password_hash).toMatch(/^16384:8:5:/);
  expect((await login(request, email, 'krótkie')).status()).toBe(200);
});

test('a session nobody uses for 14 days ends, one used yesterday goes on', async ({ page }) => {
  await signUp(page);
  const { id } = await (await page.request.get('/api/auth/me')).json();
  const unused = (days: number) =>
    sql(`UPDATE sessions SET used_at = now() - make_interval(days => $2) WHERE user_id = $1`, [id, days]);
  await unused(1);
  expect((await page.request.get('/api/auth/me')).status()).toBe(200);
  // The use was saved, so the time of it counts from now.
  const [row] = await sql<{ fresh: boolean }>(
    `SELECT used_at > now() - interval '1 minute' AS fresh FROM sessions WHERE user_id = $1`,
    [id],
  );
  expect(row.fresh).toBe(true);
  await unused(15);
  expect((await page.request.get('/api/auth/me')).status()).toBe(401);
});

/** A second device of the person, signed in with another browser. */
async function device(browser: Browser, email: string) {
  const context = await browser.newContext({ userAgent: 'Mozilla/5.0 (X11; Linux) Firefox/140.0' });
  const page = await context.newPage();
  expect((await login(page.request, email, PASSWORD)).status()).toBe(200);
  return page;
}
const emailOf = async (page: Page) => (await (await page.request.get('/api/auth/me')).json()).email as string;

test('settings show the last use of a device and disconnect agents with a new password @phone', async ({
  page,
  browser,
  baseURL,
}) => {
  await signUp(page);
  const other = await device(browser, await emailOf(page));
  const used = new Date(Date.now() - 3 * 86_400_000);
  await sql(
    `UPDATE sessions SET used_at = $2 WHERE user_id = (SELECT id FROM users WHERE email = $1)
       AND user_agent LIKE '%Firefox%'`,
    [await emailOf(page), used],
  );
  const day = used.toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', year: 'numeric' });
  await page.goto('/settings/account?open=devices');
  const devices = page.locator('app-sessions-card');
  await expect(devices.getByRole('row', { name: /Firefox/ })).toContainText(day);
  await expect(devices.getByRole('row', { name: /to urządzenie/i })).toContainText('teraz');
  // Nobody asks about agents when there are none.
  const box = page.getByLabel(/Odłącz też agenty AI/);
  await expect(box).toHaveCount(0);

  const [kept, gone] = [await apiToken(page.request), await apiToken(page.request)];
  await page.goto('/settings/account?open=password');
  const card = page.locator('app-password-card');
  const agents = card.getByLabel('Odłącz też agenty AI (2 tokeny)');
  await expect(agents).toBeChecked();
  await noSidewaysScroll(page);
  const change = async (current: string, next: string) => {
    await card.getByLabel('Obecne hasło').fill(current);
    await card.getByLabel('Nowe hasło').fill(next);
    await card.getByRole('button', { name: 'Zmień hasło' }).click();
  };
  // Refused at the field, before anything changes.
  await change(PASSWORD, 'Hasło2026!!!');
  await expect(card.getByText(/To hasło łatwo zgadnąć/).first()).toBeVisible();

  await agents.uncheck();
  await change(PASSWORD, 'zielony-rower');
  await expect(card.getByText(/Hasło zmienione/)).toBeVisible();
  const agent = await mcp(baseURL!, kept);
  await agent.client.close();
  expect((await other.request.get('/api/auth/me')).status()).toBe(401);

  await expect(agents).toBeChecked();
  await change('zielony-rower', 'czerwony-dom');
  await expect(card.getByLabel(/Odłącz też agenty AI/)).toHaveCount(0);
  for (const token of [kept, gone]) await expect(mcp(baseURL!, token)).rejects.toThrow();
  await other.context().close();
});

test('signing out everywhere disconnects agents unless told not to', async ({ page, baseURL }) => {
  await signUp(page);
  const email = await emailOf(page);
  const token = await apiToken(page.request);
  await page.goto('/settings/account?open=devices');
  const card = page.locator('app-sessions-card');
  await card.getByLabel('Odłącz też agenty AI (1 token)').uncheck();
  await card.getByRole('button', { name: 'Wyloguj wszędzie' }).click();
  await expect(page).toHaveURL(/sign-in/);
  await (await mcp(baseURL!, token)).client.close();

  await login(page.request, email, PASSWORD);
  await page.request.post('/api/auth/sessions/logout-all', { data: {} });
  await expect(mcp(baseURL!, token)).rejects.toThrow();
});

test('a token and two-step sign-in need the password @phone', async ({ page }) => {
  await signUp(page);
  const r = page.request;
  for (const data of [{ name: 'Agent' }, { name: 'Agent', password: '' }])
    expect((await r.post('/api/auth/tokens', { data })).status()).toBe(400);
  expect(
    (await r.post('/api/auth/tokens', { data: { name: 'Agent', password: 'wrong-horse' } })).status(),
  ).toBe(403);
  expect(await (await r.get('/api/auth/tokens')).json()).toEqual([]);
  expect((await r.post('/api/auth/two-factor/setup')).status()).toBe(400);
  expect((await r.post('/api/auth/two-factor/setup', { data: { password: 'wrong-horse' } })).status()).toBe(
    403,
  );
  expect((await (await r.get('/api/auth/me')).json()).twoFactor).toBe(false);

  // By keyboard alone.
  await page.goto('/ask?view=mcp');
  await expect(page.getByLabel('Nazwa tokenu')).toBeVisible();
  await page.getByLabel('Nazwa tokenu').focus();
  await page.keyboard.type('Laptop');
  await page.keyboard.press('Tab');
  await page.keyboard.type(PASSWORD);
  await page.keyboard.press('Enter');
  await expect(page.locator('pre')).toContainText('Bearer bilans_');
  await noSidewaysScroll(page);

  await page.goto('/settings/account?open=two-step');
  const card = page.locator('app-two-factor-card');
  await expect(card.getByLabel('Hasło')).toBeVisible();
  await card.getByLabel('Hasło').focus();
  await page.keyboard.type(PASSWORD);
  await page.keyboard.press('Enter');
  await expect(card.getByRole('img', { name: 'Kod QR z kluczem do aplikacji' })).toBeVisible();
  await noSidewaysScroll(page);
});

test('a short or common password is refused at the field, also from an invitation', async ({ page }) => {
  await signUp(page);
  const { token } = await (
    await page.request.post('/api/household/invites', {
      data: { email: `jan-${Date.now()}@example.com`, role: 'viewer' },
    })
  ).json();
  await page.request.post('/api/auth/logout');
  const field = async (submit: string) => {
    const input = page.getByLabel('Hasło');
    for (const [password, message] of [
      ['krótkie', /co najmniej 12 znaków/],
      ['password1234', /To hasło łatwo zgadnąć/],
    ] as const) {
      await input.fill(password);
      // The browser's own check of the length would stop the form; the server says the same.
      await input.evaluate((e: HTMLInputElement) => e.removeAttribute('minlength'));
      await page.getByRole('button', { name: submit }).click();
      await expect(input).toHaveAttribute('aria-invalid', 'true');
      await expect(page.getByText(message).first()).toBeVisible();
    }
  };
  await page.goto(`/invite/${token}`);
  await page.getByLabel('Imię').fill('Jan');
  await field('Dołącz');
  await page.goto('/');
  await page.getByRole('link', { name: 'Załóż konto' }).first().click();
  await page.getByLabel('Imię').fill('Ewa');
  await page.getByLabel('E-mail').fill(`ewa-${Date.now()}@example.com`);
  await field('Załóż konto');
});
