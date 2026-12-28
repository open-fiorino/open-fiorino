import { expect, type Page, test } from '@playwright/test';
import { confirmIt, joinHousehold, mcp, noSidewaysScroll, proofRunsOut, signUp } from './helpers';

const row = (page: Page) => page.locator('main li').filter({ hasText: 'Agent AI (MCP)' });
const agent = (page: Page) => page.getByRole('dialog', { name: 'Agent AI (MCP)' });

/** Makes a key in the open window, after the proof that it is the person, and gives it back. */
async function makeKey(page: Page, name: string, scope: 'Tylko odczyt' | 'Odczyt i zapis') {
  const window = agent(page);
  await window.getByRole('button', { name: 'Nowy klucz' }).click();
  await confirmIt(page);
  await window.getByLabel('Nazwa klucza').fill(name);
  await window.getByRole('group', { name: 'Co może klucz' }).getByRole('button', { name: scope }).click();
  await window.getByRole('button', { name: 'Utwórz klucz' }).click();
  return /Bearer (openfiorino_[\w-]+)/.exec(await window.locator('pre').innerText())![1];
}

test('from the account a key of each scope is made, used over MCP, listed and revoked @phone', async ({
  page,
  baseURL,
}) => {
  await signUp(page);
  await page.goto('/settings/account');
  await expect(row(page)).toContainText('Żaden agent nie jest połączony');
  await row(page).getByRole('button', { name: 'Agent AI (MCP)' }).click();
  await expect(page).toHaveURL(/\/settings\/account\?open=agent$/);
  const window = agent(page);
  await expect(window).toContainText(`${new URL(baseURL!).origin}/api/mcp`);
  await expect(window).toContainText('Authorization: Bearer');
  await noSidewaysScroll(page);

  await proofRunsOut(page.request);
  const reading = await makeKey(page, 'Laptop', 'Tylko odczyt');
  await expect(window.locator('pre')).toContainText('claude mcp add --transport http openfiorino');
  const reader = await mcp(baseURL!, reading);
  expect((await reader.call('list_accounts')).error).toBe(false);
  expect((await reader.call('create_account', { name: 'XTB' })).error).toBe(true);

  await proofRunsOut(page.request);
  const writing = await makeKey(page, 'Telefon', 'Odczyt i zapis');
  const writer = await mcp(baseURL!, writing);
  expect((await writer.call('create_account', { name: 'XTB' })).error).toBe(false);
  expect((await writer.call('list_accounts')).data).toMatchObject([{ name: 'XTB' }]);

  const rows = window.locator('tbody tr');
  await expect(rows.filter({ hasText: 'Laptop' })).toContainText('tylko odczyt');
  await expect(rows.filter({ hasText: 'Telefon' })).toContainText('odczyt i zapis');
  await page.keyboard.press('Escape');
  await expect(row(page)).toContainText('2 aktywne klucze');

  await row(page).getByRole('button', { name: 'Agent AI (MCP)' }).click();
  for (const name of ['Laptop', 'Telefon']) {
    await rows.filter({ hasText: name }).getByRole('button', { name: 'Unieważnij' }).click();
    await expect(rows.filter({ hasText: name })).toHaveCount(0);
  }
  await expect(reader.call('list_accounts')).rejects.toThrow();
  await expect(writer.call('list_accounts')).rejects.toThrow();
  await reader.client.close();
  await writer.client.close();
  await page.keyboard.press('Escape');
  await expect(row(page)).toContainText('Żaden agent nie jest połączony');
});

test('a viewer and a child make their own key, and see and revoke only their own', async ({
  browser,
  page,
  baseURL,
}) => {
  await signUp(page);
  const home = (await (await page.request.get('/api/auth/me')).json()).householdId;
  const owners = await (await page.request.post('/api/auth/tokens', { data: { name: 'Klucz Oli' } })).json();
  for (const role of ['viewer', 'child'] as const) {
    const other = await browser.newPage();
    await signUp(other);
    await joinHousehold(other, home, role);
    await other.goto('/settings/account?open=agent');
    await expect(agent(other).locator('tbody tr')).toHaveCount(0);
    const token = await makeKey(other, `Klucz ${role}`, 'Tylko odczyt');
    const own = await mcp(baseURL!, token);
    expect((await own.call('list_accounts')).error, role).toBe(false);
    await own.client.close();
    await expect(agent(other).locator('tbody tr')).toHaveText([new RegExp(`Klucz ${role}`)]);
    expect((await other.request.delete(`/api/auth/tokens/${owners.id}`)).ok(), role).toBe(false);
    await agent(other).getByRole('button', { name: 'Unieważnij' }).click();
    await expect(agent(other).locator('tbody tr')).toHaveCount(0);
    await other.close();
  }
  expect(await (await page.request.get('/api/auth/tokens')).json()).toMatchObject([{ name: 'Klucz Oli' }]);
});

test('the menu, the search, the settings and the proposals have no chat @phone', async ({ page }) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', {
    data: { saving: true, investing: true, loans: true, reports: true, tax: true, business: true },
  });
  for (const width of [1440, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/dashboard');
    await page.locator('app-shell main').waitFor({ state: 'attached' });
    const more = page.getByRole('navigation', { name: 'Nawigacja' }).getByRole('button', { name: 'Więcej' });
    if (await more.isVisible()) await more.click();
    await expect(page.getByText('Zapytaj OpenFiorino')).toHaveCount(0);
    await page.goto('/settings');
    await expect(page.locator('main')).toContainText('Dodatki');
    await expect(page.locator('main')).not.toContainText(/Zapytaj|Agent AI/);
  }
  const layout = await (await page.request.get('/api/layout')).json();
  expect(JSON.stringify(layout)).not.toContain('chat');
});
