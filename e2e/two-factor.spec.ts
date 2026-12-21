import { randomUUID } from 'node:crypto';
import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { codeAt, stepAt } from '../apps/api/src/auth/totp';
import { sql } from './helpers';

const PASSWORD = 'correct-horse';
/** A code `ahead` steps from now; the server takes one step either side, so tests need not wait. */
const code = (secret: string, ahead = 0) => codeAt(secret, stepAt(Date.now()) + ahead);

async function newAccount(request: APIRequestContext) {
  const email = `${randomUUID()}@example.com`;
  const r = await request.post('/api/auth/register', { data: { email, password: PASSWORD, name: 'Ola' } });
  expect(r.ok()).toBe(true);
  return { email, id: (await r.json()).id as number };
}

/** Turns two-step sign-in on over the API; gives the key and the recovery codes. */
async function enable(request: APIRequestContext) {
  const { secret } = await (
    await request.post('/api/auth/two-factor/setup', { data: { password: 'correct-horse' } })
  ).json();
  const used = code(secret);
  const r = await request.post('/api/auth/two-factor/enable', { data: { code: used } });
  expect(r.status()).toBe(200);
  return { secret: secret as string, used, recovery: (await r.json()).recoveryCodes as string[] };
}

test('two-step sign-in from settings to the next login @phone', async ({ page }) => {
  const { email } = await newAccount(page.request);
  await page.goto('/settings/account?open=two-step');
  const card = page.locator('app-two-factor-card');
  await card.getByLabel('Hasło').fill(PASSWORD);
  await card.getByRole('button', { name: 'Włącz' }).click();
  await expect(card.getByRole('img', { name: 'Kod QR z kluczem do aplikacji' })).toBeVisible();
  await card.getByText('Nie możesz zeskanować?').click();
  const secret = (await card.locator('code').textContent())!.trim();

  await card.getByLabel('Kod z aplikacji').fill('000000' === code(secret) ? '111111' : '000000');
  await card.getByRole('button', { name: 'Potwierdź i włącz' }).click();
  await expect(card.getByText(/Nieprawidłowy kod/)).toBeVisible();
  const used = code(secret);
  await card.getByLabel('Kod z aplikacji').fill(used);
  await card.getByRole('button', { name: 'Potwierdź i włącz' }).click();
  const codes = card.getByRole('list', { name: 'Kody zapasowe' }).getByRole('listitem');
  await expect(codes).toHaveCount(10);
  const recovery = (await codes.first().textContent())!.trim();
  await card.getByRole('button', { name: 'Zapisane, zamknij' }).click();
  await expect(card.getByText(/^Włączone\./)).toBeVisible();

  await page.request.post('/api/auth/logout');
  await page.goto('/sign-in');
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Hasło').fill(PASSWORD);
  await page.getByRole('button', { name: 'Zaloguj się' }).click();
  await page.getByLabel('Kod z aplikacji').fill(used);
  await page.getByRole('button', { name: 'Zaloguj się' }).click();
  await expect(page.getByText(/Nieprawidłowy kod/)).toBeVisible();
  await page.getByLabel('Kod z aplikacji').fill(code(secret, 1));
  await page.getByRole('button', { name: 'Zaloguj się' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto('/settings/account?open=two-step');
  await card.getByLabel('Hasło').fill(PASSWORD);
  await card.getByLabel('Kod z aplikacji').fill(recovery);
  await card.getByRole('button', { name: 'Wyłącz' }).click();
  await expect(card.getByText(/Dwuetapowe logowanie wyłączone/)).toBeVisible();
  await page.getByRole('dialog').getByRole('button', { name: 'Zamknij' }).click();
  await expect(page.getByText('Wyłączone, zalecamy włączyć')).toBeVisible();
});

test('a password without the code opens no session', async ({ playwright, baseURL }) => {
  const owner = await playwright.request.newContext({ baseURL });
  const { email } = await newAccount(owner);
  const { secret } = await enable(owner);

  const stranger = await playwright.request.newContext({ baseURL });
  const r = await stranger.post('/api/auth/login', { data: { email, password: PASSWORD } });
  expect(r.status()).toBe(200);
  expect(await r.json()).toEqual({ twoFactor: true });
  expect(r.headers()['set-cookie']).toBeUndefined();
  expect((await stranger.get('/api/auth/me')).status()).toBe(401);

  const wrongPassword = await stranger.post('/api/auth/login', {
    data: { email, password: 'wrong-password', code: code(secret, 1) },
  });
  expect(wrongPassword.status()).toBe(401);
  expect((await stranger.get('/api/auth/me')).status()).toBe(401);
  await owner.dispose();
  await stranger.dispose();
});

test('each code works once and wrong codes get blocked', async ({ playwright, baseURL }) => {
  const owner = await playwright.request.newContext({ baseURL });
  const { email } = await newAccount(owner);
  const { secret, used, recovery } = await enable(owner);
  const login = async (c: string) => {
    const ctx = await playwright.request.newContext({ baseURL });
    const r = await ctx.post('/api/auth/login', { data: { email, password: PASSWORD, code: c } });
    const result = {
      status: r.status(),
      message: r.ok() ? '' : (await r.json()).message,
      me: (await ctx.get('/api/auth/me')).status(),
    };
    await ctx.dispose();
    return result;
  };

  expect(await login(used)).toMatchObject({ status: 401 });
  expect(await login(code(secret, 1))).toMatchObject({ status: 200, me: 200 });
  expect(await login(code(secret, 1))).toMatchObject({ status: 401, me: 401 });
  expect(await login(recovery[0]!.toUpperCase())).toMatchObject({ status: 200, me: 200 });
  expect(await login(recovery[0]!)).toMatchObject({ status: 401, me: 401 });

  for (let i = 0; i < 4; i++) expect((await login('123')).status).toBe(401);
  const blocked = await login(recovery[1]!);
  expect(blocked).toMatchObject({ status: 401, me: 401 });
  expect(blocked.message).toContain('Za dużo');
  await owner.dispose();
});

test('the key does not come back from the API once it is on', async ({ page }) => {
  await newAccount(page.request);
  const { secret } = await enable(page.request);
  for (const url of ['auth/me', 'auth/sessions', 'account/export']) {
    const body = await (await page.request.get(`/api/${url}`)).text();
    expect(body, url).not.toContain(secret);
  }
  expect((await (await page.request.get('/api/auth/me')).json()).twoFactor).toBe(true);
  const again = await page.request.post('/api/auth/two-factor/setup', {
    data: { password: 'correct-horse' },
  });
  expect(again.status()).toBe(409);
  expect(await again.text()).not.toContain(secret);
  const twice = await page.request.post('/api/auth/two-factor/enable', { data: { code: code(secret, 1) } });
  expect(twice.status()).toBe(409);
});

test('turning it off needs both the password and a code', async ({ page }) => {
  const { id } = await newAccount(page.request);
  const { secret } = await enable(page.request);
  const off = (data: object) => page.request.post('/api/auth/two-factor/disable', { data });
  expect((await off({ password: 'wrong-password', code: code(secret, 1) })).status()).toBe(403);
  expect(
    (await off({ password: PASSWORD, code: '000000' === code(secret, 1) ? '111111' : '000000' })).status(),
  ).toBe(403);
  expect((await off({ password: PASSWORD })).status()).toBe(400);
  expect((await off({ password: PASSWORD, code: code(secret, 1) })).status()).toBe(204);
  const [row] = await sql<{ secret: string | null; codes: number }>(
    `SELECT totp_secret AS secret, (SELECT count(*) FROM recovery_codes WHERE user_id = $1)::int AS codes
     FROM users WHERE id = $1`,
    [id],
  );
  expect(row).toEqual({ secret: null, codes: 0 });
});

test('the device list signs out one device or all of them', async ({ page, browser }) => {
  const { email } = await newAccount(page.request);
  const phone = await browser.newPage({
    userAgent:
      'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1',
  });
  await phone.request.post('/api/auth/login', { data: { email, password: PASSWORD } });
  const laptop = await browser.newPage();
  await laptop.request.post('/api/auth/login', { data: { email, password: PASSWORD } });

  await page.goto('/settings/account?open=devices');
  const card = page.locator('app-sessions-card');
  await expect(card.getByRole('row')).toHaveCount(4);
  await expect(card.getByRole('row').nth(1)).toContainText('To urządzenie');
  await card.getByRole('button', { name: /^Wyloguj Safari, iPhone/ }).click();
  await expect(card.getByRole('row')).toHaveCount(3);
  expect((await phone.request.get('/api/auth/me')).status()).toBe(401);
  expect((await laptop.request.get('/api/auth/me')).status()).toBe(200);

  await card.getByRole('button', { name: 'Wyloguj wszędzie' }).click();
  await expect(page).toHaveURL(/\/sign-in/);
  expect((await laptop.request.get('/api/auth/me')).status()).toBe(401);
  expect((await page.request.get('/api/auth/me')).status()).toBe(401);
  await phone.close();
  await laptop.close();
});

test('the e-mail changes only with the password', async ({ page }) => {
  await newAccount(page.request);
  const taken = await newAccountElsewhere(page);
  const next = `${randomUUID()}@example.com`;
  await page.goto('/settings/account?open=email');
  const card = page.locator('app-email-card');
  await card.getByLabel('Nowy adres e-mail').fill(next);
  await card.getByLabel('Hasło').fill('wrong-password');
  await card.getByRole('button', { name: 'Zmień e-mail' }).click();
  await expect(card.getByText('Nieprawidłowe hasło.')).toBeVisible();

  await card.getByLabel('Nowy adres e-mail').fill(taken.toUpperCase());
  await card.getByLabel('Hasło').fill(PASSWORD);
  await card.getByRole('button', { name: 'Zmień e-mail' }).click();
  await expect(card.getByText(/ma już inne konto/)).toBeVisible();

  await card.getByLabel('Nowy adres e-mail').fill(next);
  await card.getByLabel('Hasło').fill(PASSWORD);
  await card.getByRole('button', { name: 'Zmień e-mail' }).click();
  await expect(card.getByText(`Zapisane. Od teraz logujesz się adresem ${next}.`)).toBeVisible();
  await page.request.post('/api/auth/logout');
  expect(
    (await page.request.post('/api/auth/login', { data: { email: next, password: PASSWORD } })).ok(),
  ).toBe(true);
});

async function newAccountElsewhere(page: Page): Promise<string> {
  const ctx = await page.context().browser()!.newContext();
  const { email } = await newAccount(ctx.request);
  await ctx.close();
  return email;
}
