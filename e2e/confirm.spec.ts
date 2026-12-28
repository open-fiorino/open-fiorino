import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { ROUTES } from '../apps/api/src/testing/access-map';
import { apiToken, confirmIt, joinHousehold, proofRunsOut, signUp, sql } from './helpers';

const PASSWORD = 'correct-horse';
const proof = (page: Page) => page.getByRole('dialog', { name: 'Potwierdź, że to Ty' });
const confirm = (r: APIRequestContext, password = PASSWORD) =>
  r.post('/api/auth/confirm', { data: { password } });

/** Every route that needs a proof, apart from those of `passkeys.spec.ts` and `provider.spec.ts`, with a request that is fine otherwise. */
const ACTIONS: Record<string, object> = {
  'POST /api/auth/two-factor/setup': {},
  'POST /api/auth/two-factor/disable': { code: '000000' },
  'POST /api/auth/tokens': { name: 'Agent' },
  'POST /api/auth/email': { email: 'nowy-adres@example.com' },
  'POST /api/auth/password': { password: 'zielony-rower' },
  // The last way of signing in.
  'DELETE /api/auth/password': {},
  'POST /api/household/moving/x': {},
  'POST /api/auth/delete': {},
};

test('every sensitive action is refused without a proof and goes on after one', async ({ page }) => {
  const listed = Object.entries(ROUTES)
    .filter(([, r]) => r.confirm === 'always' && (!r.way || r.way === 'password'))
    .map(([key]) => key.replace(':token', 'x'));
  expect(Object.keys(ACTIONS).sort()).toEqual(listed.sort());

  await signUp(page);
  const r = page.request;
  const send = async (route: string) => {
    const [method, path] = route.split(' ') as [string, string];
    const answer = await r.fetch(path, { method, data: ACTIONS[route] });
    return { status: answer.status(), code: answer.ok() ? '' : (await answer.json()).code };
  };
  await proofRunsOut(r);
  for (const route of Object.keys(ACTIONS))
    expect(await send(route), route).toEqual({ status: 403, code: 'auth.confirm' });
  expect((await confirm(r)).status()).toBe(204);
  // One proof is enough for all of them; what is still wrong is told by the action itself.
  for (const route of Object.keys(ACTIONS)) expect((await send(route)).code, route).not.toBe('auth.confirm');
  expect((await r.get('/api/auth/me')).status()).toBe(401);
});

test('a proof belongs to one device and one session, and an MCP token has none', async ({
  page,
  browser,
  baseURL,
}) => {
  await signUp(page);
  const { email } = await (await page.request.get('/api/auth/me')).json();
  const token = await apiToken(page.request);
  const other = await browser.newPage();
  await other.request.post('/api/auth/login', { data: { email, password: PASSWORD } });
  await proofRunsOut(page.request);
  await confirm(page.request);
  const make = (p: Page) => p.request.post('/api/auth/tokens', { data: { name: 'Agent' } });
  expect((await make(page)).ok()).toBe(true);
  expect((await make(other)).status()).toBe(403);
  // Signing in is a proof, and the end of the session is its end.
  await other.request.post('/api/auth/logout');
  await other.request.post('/api/auth/login', { data: { email, password: PASSWORD } });
  expect((await make(other)).ok()).toBe(true);

  const agent = await browser.newContext({
    baseURL,
    extraHTTPHeaders: { Authorization: `Bearer ${token}` },
  });
  expect((await confirm(agent.request)).status()).toBe(401);
  expect((await agent.request.post('/api/auth/tokens', { data: { name: 'x' } })).status()).toBe(401);
  await agent.close();
  await other.close();
});

test('five wrong passwords in the window wait a minute', async ({ page }) => {
  await signUp(page);
  await proofRunsOut(page.request);
  await page.goto('/settings/account?open=email');
  for (let i = 0; i < 5; i++)
    await expect(
      (await confirmIt(page, `nie-to-haslo-${i}`)).getByText('Nieprawidłowe hasło.'),
    ).toBeVisible();
  await expect((await confirmIt(page)).getByText(/Za dużo nieudanych prób/)).toBeVisible();
  await expect(page.locator('app-email-card')).toHaveCount(0);
});

test('each screen asks in the same window, and Escape leaves everything as it was @phone', async ({
  page,
}) => {
  await signUp(page);
  await proofRunsOut(page.request);
  for (const [entry, card] of [
    [/^E-mail/, 'app-email-card'],
    [/^Hasło/, 'app-password-card'],
    [/^Dwuetapowe logowanie/, 'app-two-factor-card'],
    [/^Usuń konto/, 'app-remove-account'],
  ] as const) {
    await page.goto('/settings/account');
    await page.locator('main').getByRole('button', { name: entry }).click();
    await expect(proof(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(proof(page)).toHaveCount(0);
    await expect(page.locator(card)).toHaveCount(0);
    await expect(page).toHaveURL(/\/settings\/account$/);
  }
  await page.goto('/settings/account?open=agent');
  await page.getByRole('button', { name: 'Nowy klucz' }).click();
  await proof(page).getByRole('button', { name: 'Anuluj' }).click();
  await expect(page.getByLabel('Nazwa klucza')).toHaveCount(0);

  // A proof that runs out while the form is open: nothing typed is lost, and the request goes on.
  await page.getByRole('button', { name: 'Nowy klucz' }).click();
  await confirmIt(page);
  await page.getByLabel('Nazwa klucza').fill('Laptop');
  await proofRunsOut(page.request);
  await page.getByRole('button', { name: 'Utwórz klucz' }).click();
  await confirmIt(page);
  await expect(page.locator('pre')).toContainText('Bearer openfiorino_');
  expect(await (await page.request.get('/api/auth/tokens')).json()).toMatchObject([{ name: 'Laptop' }]);
});

test('an account without a password is told whom to ask', async ({ page, browser }) => {
  await signUp(page);
  const { householdId } = await (await page.request.get('/api/auth/me')).json();
  const other = await browser.newPage();
  await signUp(other);
  const id = await joinHousehold(other, householdId, 'viewer');
  await sql('UPDATE users SET password_hash = NULL WHERE id = $1', [id]);
  await proofRunsOut(other.request);
  await other.goto('/settings/account?open=email');
  await expect(proof(other)).toContainText('Poproś administratora serwera o jednorazowy link');
  await expect(proof(other).getByLabel('Hasło')).toHaveCount(0);
  await other.close();
});
