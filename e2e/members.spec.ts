import { randomUUID } from 'node:crypto';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { mbankFile, noSidewaysScroll, type Role, signUp, sql, uploadBank } from './helpers';

const mail = () => `${randomUUID()}@example.com`;

async function invite(owner: Page, role: Exclude<Role, 'owner'>, email = mail()) {
  const r = await owner.request.post('/api/household/invites', { data: { email, role } });
  expect(r.status()).toBe(201);
  return { ...(await r.json()), email } as { id: number; token: string; email: string };
}

async function join(browser: Browser, token: string, name: string): Promise<{ page: Page; id: number }> {
  const page = await browser.newPage();
  const r = await page.request.post('/api/auth/join', { data: { token, name, password: 'correct-horse' } });
  expect(r.status()).toBe(201);
  return { page, id: (await r.json()).id };
}

async function mcp(baseURL: string, token: string) {
  const client = new Client({ name: 'test', version: '1' });
  await client.connect(
    new StreamableHTTPClientTransport(new URL('/api/mcp', baseURL), {
      requestInit: { headers: { Authorization: `Bearer ${token}` } },
    }),
  );
  return client;
}

test('an invitation link works once, runs out and can be taken back', async ({ browser, page }) => {
  await signUp(page);
  const first = await invite(page, 'importer');
  const shown = await (await page.request.get(`/api/auth/invite/${first.token}`)).json();
  // Whoever has the link learns neither the whole address nor the name of the home.
  expect(shown).toEqual({ email: `${first.email[0]}•••@e•••.com`, role: 'importer' });

  const jan = await join(browser, first.token, 'Jan');
  const me = await (await jan.page.request.get('/api/auth/me')).json();
  expect(me).toMatchObject({ email: first.email, role: 'importer' });
  const again = await jan.page.request.post('/api/auth/join', {
    data: { token: first.token, name: 'Drugi', password: 'correct-horse' },
  });
  expect(again.status()).toBe(404);

  const old = await invite(page, 'viewer');
  await sql(`UPDATE invites SET expires_at = now() - interval '1 minute' WHERE id = $1`, [old.id]);
  expect((await page.request.get(`/api/auth/invite/${old.token}`)).status()).toBe(404);

  const taken = await invite(page, 'viewer');
  expect((await page.request.delete(`/api/household/invites/${taken.id}`)).status()).toBe(204);
  const late = await page.request.post('/api/auth/join', {
    data: { token: taken.token, name: 'Ewa', password: 'correct-horse' },
  });
  expect(late.status()).toBe(404);

  const fresh = await invite(page, 'child');
  await page.goto(`/invite/${fresh.token}`);
  await expect(page.getByRole('heading', { name: /zaprasza Cię do wspólnego domu$/ })).toBeVisible();
  const expiry = await sql<{ days: number }>(
    `SELECT round(extract(epoch FROM expires_at - created_at) / 86400) AS days FROM invites WHERE id = $1`,
    [fresh.id],
  );
  expect(Number(expiry[0].days)).toBe(7);
  await jan.page.close();
});

test('only the owner invites and changes roles', async ({ browser, page }) => {
  await signUp(page);
  const jan = await join(browser, (await invite(page, 'importer')).token, 'Jan');
  const r = jan.page.request;
  expect((await r.post('/api/household/invites', { data: { email: mail(), role: 'viewer' } })).status()).toBe(
    403,
  );
  expect((await r.patch(`/api/household/members/${jan.id}`, { data: { role: 'owner' } })).status()).toBe(403);
  expect((await r.post(`/api/household/members/${jan.id}/revoke`)).status()).toBe(403);
  expect((await r.get(`/api/household/members/${jan.id}/preview`)).status()).toBe(403);
  expect((await r.get('/api/household')).status()).toBe(200);
  await jan.page.close();
});

test('taking access away ends the sessions and tokens of that person at once @phone', async ({
  browser,
  page,
  baseURL,
}) => {
  await signUp(page);
  const ewa = await join(browser, (await invite(page, 'viewer')).token, 'Ewa');
  const second = await browser.newPage();
  const { email } = await (await ewa.page.request.get('/api/auth/me')).json();
  await second.request.post('/api/auth/login', { data: { email, password: 'correct-horse' } });
  const token = (
    await (
      await ewa.page.request.post('/api/auth/tokens', { data: { name: 'Agent', password: 'correct-horse' } })
    ).json()
  ).token;
  expect((await second.request.get('/api/auth/me')).status()).toBe(200);

  await page.goto('/household');
  await page.getByRole('button', { name: 'Odbierz dostęp' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Odbierz dostęp' }).click();
  await expect(page.getByText('Ewa nie ma już dostępu.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Przywróć dostęp' })).toBeVisible();
  await noSidewaysScroll(page);

  expect((await ewa.page.request.get('/api/auth/me')).status()).toBe(401);
  expect((await second.request.get('/api/auth/me')).status()).toBe(401);
  await expect(mcp(baseURL!, token)).rejects.toThrow();
  const login = await second.request.post('/api/auth/login', { data: { email, password: 'correct-horse' } });
  expect(login.status()).toBe(401);

  expect((await page.request.post(`/api/household/members/${ewa.id}/restore`)).status()).toBe(204);
  const back = await second.request.post('/api/auth/login', { data: { email, password: 'correct-horse' } });
  expect(back.status()).toBe(200);
  await ewa.page.close();
  await second.close();
});

test('the last owner can be neither removed nor demoted', async ({ browser, page }) => {
  await signUp(page);
  const me = await (await page.request.get('/api/auth/me')).json();
  const jan = await join(browser, (await invite(page, 'importer')).token, 'Jan');
  const o = page.request;
  expect((await o.patch(`/api/household/members/${me.id}`, { data: { role: 'importer' } })).status()).toBe(
    409,
  );
  expect((await o.post(`/api/household/members/${me.id}/revoke`)).status()).toBe(400);
  expect((await (await o.get('/api/auth/me')).json()).role).toBe('owner');

  expect((await o.patch(`/api/household/members/${jan.id}`, { data: { role: 'owner' } })).status()).toBe(204);
  expect((await o.post(`/api/household/members/${jan.id}/revoke`)).status()).toBe(204);
  expect((await o.patch(`/api/household/members/${me.id}`, { data: { role: 'viewer' } })).status()).toBe(409);
  expect((await o.post(`/api/household/members/${jan.id}/restore`)).status()).toBe(204);
  expect((await o.patch(`/api/household/members/${me.id}`, { data: { role: 'viewer' } })).status()).toBe(204);
  await jan.page.close();
});

test('balance only takes the transactions of an account away in the app and through MCP @phone', async ({
  browser,
  page,
  baseURL,
}) => {
  await signUp(page);
  const ola = await (await page.request.get('/api/auth/me')).json();
  const account = (
    await (await uploadBank(page.request, mbankFile([['2026-12-01', 'Zakupy Oli', '', -42]]))).json()
  ).accountId;
  const jan = await join(browser, (await invite(page, 'importer')).token, 'Jan');
  const token = (
    await (
      await jan.page.request.post('/api/auth/tokens', { data: { name: 'Agent', password: 'correct-horse' } })
    ).json()
  ).token;
  const client = await mcp(baseURL!, token);
  const search = async () => {
    const r = await client.callTool({ name: 'search_bank_transactions', arguments: { account } });
    return JSON.parse((r.content as { text: string }[])[0].text).total;
  };
  const listed = async () =>
    (await (await jan.page.request.get(`/api/bank/transactions?account=${account}`)).json()).total;
  expect(await listed()).toBe(1);
  expect(await search()).toBe(1);

  const jansOwn = await jan.page.request.put('/api/household/visibility', {
    data: { kind: 'bank', id: account, userId: jan.id, level: 'balance' },
  });
  expect(jansOwn.status()).toBe(403);

  await page.goto('/household');
  const cell = page.getByRole('combobox', { name: /Jan widzi/ });
  await cell.selectOption('balance');
  await expect
    .poll(async () => (await (await page.request.get('/api/household/visibility')).json()).accounts[0].levels)
    .toContainEqual(expect.objectContaining({ userId: jan.id, level: 'balance' }));

  expect(await listed()).toBe(0);
  expect(await search()).toBe(0);
  const accounts = await (await jan.page.request.get('/api/bank/accounts')).json();
  expect(accounts.find((a: { id: number }) => a.id === account).level).toBe('balance');

  expect(
    (
      await page.request.put('/api/household/visibility', {
        data: { kind: 'bank', id: account, userId: ola.id, level: 'hidden' },
      })
    ).status(),
  ).toBe(400);
  await noSidewaysScroll(page);
  await client.close();
  await jan.page.close();
});

test('new accounts start at the default level, also for people who join later', async ({ browser, page }) => {
  await signUp(page);
  const jan = await join(browser, (await invite(page, 'importer')).token, 'Jan');
  expect(
    (await page.request.put('/api/household/default', { data: { defaultLevel: 'hidden' } })).status(),
  ).toBe(204);
  const account = (
    await (await uploadBank(page.request, mbankFile([['2026-12-01', 'Prezent', '', -10]]))).json()
  ).accountId;
  const ewa = await join(browser, (await invite(page, 'viewer')).token, 'Ewa');
  for (const p of [jan, ewa]) {
    const ids = (await (await p.page.request.get('/api/bank/accounts')).json()).map(
      (a: { id: number }) => a.id,
    );
    expect(ids).not.toContain(account);
    expect((await (await p.page.request.get(`/api/bank/transactions?account=${account}`)).json()).total).toBe(
      0,
    );
  }
  await jan.page.close();
  await ewa.page.close();
});

test('the preview shows what a person sees without what they hide from the owner', async ({
  browser,
  page,
}) => {
  await signUp(page);
  const jan = await join(browser, (await invite(page, 'importer')).token, 'Jan');
  await uploadBank(
    page.request,
    mbankFile([['2026-12-01', 'Wspólne', '', -10]], '11 1140 2004 0000 3002 0000 0001'),
  );
  const secret = (
    await (
      await uploadBank(
        jan.page.request,
        mbankFile([['2026-12-01', 'Prezent', '', -10]], '11 1140 2004 0000 3002 0000 0002', 'jan.csv'),
      )
    ).json()
  ).accountId;
  const me = await (await page.request.get('/api/auth/me')).json();
  await jan.page.request.put('/api/household/visibility', {
    data: { kind: 'bank', id: secret, userId: me.id, level: 'hidden' },
  });
  const preview = await (await page.request.get(`/api/household/members/${jan.id}/preview`)).json();
  expect(preview.accounts.map((a: { id: number }) => a.id)).not.toContain(secret);
  expect(preview.accounts).toHaveLength(1);
  expect(preview.accounts[0].level).toBe('full');

  await page.goto(`/household?preview=${jan.id}`);
  await expect(page.getByRole('heading', { name: 'Tak widzi Jan' })).toBeVisible();
  await jan.page.close();
});

test('whose money narrows every list to one person or the shared accounts', async ({ browser, page }) => {
  await signUp(page);
  const me = await (await page.request.get('/api/auth/me')).json();
  const jan = await join(browser, (await invite(page, 'importer')).token, 'Jan');
  const mine = (await (await uploadBank(page.request, mbankFile([['2026-12-01', 'Moje', '', -10]]))).json())
    .accountId;
  const his = (
    await (
      await uploadBank(
        jan.page.request,
        mbankFile([['2026-12-01', 'Jana', '', -20]], '11 1140 2004 0000 3002 0000 0009', 'jan.csv'),
      )
    ).json()
  ).accountId;
  const ids = async () =>
    (await (await page.request.get('/api/bank/accounts')).json()).map((a: { id: number }) => a.id).sort();
  expect(await ids()).toEqual([mine, his].sort());

  await page.goto('/transactions');
  await page.getByText('Czyje pieniądze').first().click();
  await page.getByRole('button', { name: /^Jan/ }).first().click();
  await expect(page.locator('app-whose summary').first()).toContainText('Jan');
  expect(await ids()).toEqual([his]);
  expect((await (await page.request.get('/api/auth/me')).json()).whose).toBe(jan.id);

  expect((await page.request.put('/api/household/whose', { data: { whose: 'shared' } })).status()).toBe(204);
  expect(await ids()).toEqual([]);
  expect((await page.request.get(`/api/bank/accounts`)).status()).toBe(200);
  expect((await page.request.put('/api/household/whose', { data: { whose: me.id } })).status()).toBe(204);
  expect(await ids()).toEqual([mine]);
  expect((await page.request.put('/api/household/whose', { data: { whose: 'all' } })).status()).toBe(204);
  expect(await ids()).toEqual([mine, his].sort());
  expect((await jan.page.request.get('/api/bank/accounts')).status()).toBe(200);
  expect((await (await jan.page.request.get('/api/bank/accounts')).json()).length).toBe(2);
  await jan.page.close();
});

test('whose money leaves the export, a category rule and removing a bill whole', async ({
  browser,
  page,
}) => {
  await signUp(page);
  const me = await (await page.request.get('/api/auth/me')).json();
  const jan = await join(browser, (await invite(page, 'importer')).token, 'Jan');
  const mine = (
    await (await uploadBank(page.request, mbankFile([['2026-12-01', 'Piekarnia Kłos', '', -10]]))).json()
  ).accountId;
  const his = (
    await (
      await uploadBank(
        jan.page.request,
        mbankFile([['2026-12-02', 'Piekarnia Kłos', '', -20]], '11 1140 2004 0000 3002 0000 0009', 'jan.csv'),
      )
    ).json()
  ).accountId;
  const bill = await page.request.post('/api/bills', {
    data: { name: 'Prąd', amount: 10, cycle: 'monthly', anchor: '2027-01-10', accountId: his },
  });
  expect(bill.status()).toBe(201);
  expect((await page.request.put('/api/household/whose', { data: { whose: me.id } })).status()).toBe(204);

  const exported = await (await page.request.get('/api/account/export')).json();
  const exportedAccounts = exported.tables.bank_accounts.map((a: { id: number }) => a.id).sort();
  expect(exportedAccounts).toEqual([mine, his].sort());

  const [row] = (await (await page.request.get('/api/bank/transactions')).json()).items;
  const [category] = await (await page.request.get('/api/bank/categories')).json();
  const rule = await page.request.patch(`/api/bank/transactions/${row.id}`, {
    data: { categoryId: category.id, rule: 'piekarnia kłos' },
  });
  expect((await rule.json()).changed).toBe(1);
  const hisRows = (await (await jan.page.request.get(`/api/bank/transactions?account=${his}`)).json()).items;
  expect(hisRows.map((t: { categoryId: number }) => t.categoryId)).toEqual([category.id]);

  expect((await page.request.delete(`/api/bills/${(await bill.json()).id}`)).status()).toBe(204);
  await jan.page.close();
});

test('a child sees only the envelope and jar made for them', async ({ browser, page }) => {
  await signUp(page);
  const kid = await join(browser, (await invite(page, 'child')).token, 'Zosia');
  const month = new Date().toISOString().slice(0, 7);
  await page.request.post('/api/envelopes', { data: { month, name: 'Jedzenie', group: 'daily', plan: 100 } });
  await page.request.post('/api/envelopes', {
    data: { month, name: 'Kieszonkowe', group: 'daily', plan: 50, userId: kid.id },
  });
  await page.request.put('/api/savings', { data: { jars: true } });
  await page.request.post('/api/savings/jars', {
    data: { name: 'Remont', target: 1000, monthly: 100, due: '2030-12' },
  });
  await page.request.post('/api/savings/jars', {
    data: { name: 'Rower', target: 1600, monthly: 100, due: '2030-12', userId: kid.id },
  });
  const envelopes = await (await kid.page.request.get(`/api/envelopes?month=${month}`)).json();
  expect(JSON.stringify(envelopes)).toContain('Kieszonkowe');
  expect(JSON.stringify(envelopes)).not.toContain('Jedzenie');
  const jars = JSON.stringify(await (await kid.page.request.get('/api/savings/jars')).json());
  expect(jars).toContain('Rower');
  expect(jars).not.toContain('Remont');
  const all = JSON.stringify(await (await page.request.get(`/api/envelopes?month=${month}`)).json());
  expect(all).toContain('Jedzenie');
  expect(all).toContain('Kieszonkowe');
  await kid.page.close();
});

test('the invitation page lets a new person in @phone', async ({ browser, page }) => {
  await signUp(page);
  const { token, email } = await invite(page, 'viewer');
  const guest = await browser.newPage({ viewport: page.viewportSize() ?? undefined });
  await guest.goto(`/invite/${token}`);
  await guest.getByLabel('Imię').fill('Ewa');
  await guest.getByLabel('Hasło').fill('correct-horse');
  await guest.getByRole('button', { name: 'Dołącz' }).click();
  await expect(guest).toHaveURL(/\/dashboard/);
  await noSidewaysScroll(guest);
  expect((await (await guest.request.get('/api/auth/me')).json()).email).toBe(email);
  await guest.goto(`/invite/${token}`);
  await expect(guest.getByRole('heading', { name: 'Ten link już nie działa' })).toBeVisible();
  await guest.close();
});

test('the invitation offers three roles, each with what it may do, and a switch for a child @phone', async ({
  page,
}) => {
  await signUp(page);
  await page.goto('/household');
  const roles: [string, string, string][] = [
    ['Administrator', 'Dodaje, zmienia i usuwa dane, zaprasza i nadaje role', 'owner'],
    ['Import i eksport', 'Ogląda, wgrywa pliki i pobiera dane, niczego nie zmienia ręcznie', 'importer'],
    ['Tylko odczyt', 'Tylko ogląda, niczego nie zmienia i nie pobiera', 'viewer'],
  ];
  for (const child of [false, true]) {
    for (const [name, can, role] of child ? roles.slice(2) : roles) {
      await page.getByRole('button', { name: 'Zaproś osobę' }).click();
      const dialog = page.getByRole('dialog', { name: 'Zaproś osobę' });
      const picker = dialog.getByRole('group', { name: 'Rola' });
      await expect(picker.getByRole('button')).toHaveCount(3);
      const choice = picker.getByRole('button', { name: new RegExp(`^${name}`) });
      await expect(choice).toContainText(can);
      await choice.click();
      const kid = dialog.getByLabel('Konto dziecka');
      await expect(kid).toHaveCount(role === 'viewer' ? 1 : 0);
      if (child) await kid.check();
      await dialog.getByLabel('E-mail').fill(`${role}-${child}@example.com`);
      await noSidewaysScroll(page);
      await dialog.getByRole('button', { name: 'Utwórz link' }).click();
      const link = await dialog.getByTestId('invite-link').locator('pre').innerText();
      const shown = await (await page.request.get(`/api/auth/invite/${link.split('/').at(-1)}`)).json();
      expect(shown.role).toBe(child ? 'child' : role);
      await dialog.getByRole('button', { name: 'Gotowe' }).click();
    }
  }
  await expect(page.getByText(/^Tylko odczyt, konto dziecka · link ważny do/)).toBeVisible();
});

test('the switch of a child goes back when the change was refused, and asks once', async ({
  browser,
  page,
}) => {
  await signUp(page);
  await join(browser, (await invite(page, 'viewer')).token, 'Ewa');
  await page.goto('/household');
  let asked = 0;
  await page.route('**/api/household/members/*', (r) => {
    asked++;
    return r.fulfill({ status: 500, json: {} });
  });
  const child = page.getByLabel('Konto dziecka');
  await child.click();
  await expect(page.locator('ui-notice').filter({ hasText: 'Coś poszło nie tak' })).toBeVisible();
  await expect(child).not.toBeChecked();
  await page.waitForTimeout(300);
  expect(asked).toBe(1);
});
