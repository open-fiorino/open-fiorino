import { randomUUID } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { apiToken, mbankFile, mcp, type Role, signUp, uploadBank, loanView } from './helpers';
import { seed, VIEWS } from './seed';

/** Labels of actions that change household data; personal settings, feedback and the chat are allowed. */
const WRITE =
  /^(\+\s*)?(dodaj|zapisz|usuń|wgraj|importuj|zaimportuj|utwórz|załóż|nowa|nowy|przenieś|skopiuj|edytuj|zmień|popraw|zaproś|odbierz|przywróć|ukryj|odkryj|nadpłata|dołóż|ustal|ustaw|przypisz|przyjmij|zatwierdź|odrzuć|cofnij|podziel|wpłać|zaznacz|oznacz|wskaż|sprawdź teraz|porównaj|rozpocznij|zacznij)(?=[\s…:]|$)/i;
const PERSONAL =
  /^(zapisz zmiany w profilu|zmień hasło|zmień e-mail|zmień adres|utwórz token|usuń token|usuń konto|wyloguj|dodaj aplikację|wyłącz|włącz|zapisz układ|przywróć domyślny|przywróć układ domyślny|dodaj zgłoszenie|zgłoś|wyślij|nowa rozmowa|usuń rozmowę|cofnij zgodę|dodaj przypomnienie|dodaj do kalendarza)/i;

const mail = () => `${randomUUID()}@example.com`;

async function join(browser: Browser, owner: Page, role: Exclude<Role, 'owner'>, name: string) {
  const invite = await (
    await owner.request.post('/api/household/invites', { data: { email: mail(), role } })
  ).json();
  const page = await browser.newPage();
  const r = await page.request.post('/api/auth/join', {
    data: { token: invite.token, name, password: 'correct-horse' },
  });
  expect(r.status()).toBe(201);
  return { page, id: (await r.json()).id as number };
}

/** Visible buttons, links and file pickers whose name says they change something. */
async function writeActions(page: Page): Promise<string[]> {
  const found = await page
    .locator('button, a, [role="button"], input[type="file"], input[type="checkbox"]')
    .evaluateAll((els) =>
      els
        .filter((e) => {
          const r = e.getBoundingClientRect();
          const s = getComputedStyle(e);
          return (
            (r.width > 1 && r.height > 1 && s.visibility !== 'hidden') ||
            (e as HTMLInputElement).type === 'file'
          );
        })
        .map((e) =>
          (e as HTMLInputElement).type === 'file'
            ? 'Wgraj plik'
            : (e.getAttribute('aria-label') ?? e.textContent ?? '').trim().replace(/\s+/g, ' '),
        ),
    );
  return found.filter((t) => WRITE.test(t) && !PERSONAL.test(t));
}

async function settle(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState('networkidle');
  await expect(page.locator('ui-skeleton')).toHaveCount(0);
}

test('a person who only looks finds no action that writes on any screen', async ({ browser, page }) => {
  test.setTimeout(180_000);
  const views = [...VIEWS, ...(await seed(page))];
  const ewa = await join(browser, page, 'viewer', 'Ewa');
  await ewa.page.request.patch('/api/layout/features', {
    data: {
      saving: true,
      investing: true,
      loans: true,
      reports: true,
      tax: true,
      business: true,
      chat: true,
    },
  });

  for (const url of ['/transactions', '/envelopes', '/loans']) {
    await settle(page, url);
    expect(await writeActions(page), `the owner writes on ${url}`).not.toEqual([]);
  }
  const writes: string[] = [];
  ewa.page.on('request', (r) => {
    if (r.method() !== 'GET' && r.url().includes('/api/')) writes.push(`${r.method()} ${r.url()}`);
  });
  const left: Record<string, string[]> = {};
  for (const url of views) {
    await settle(ewa.page, url);
    const found = await writeActions(ewa.page);
    if (found.length) left[url] = found;
  }
  expect(left).toEqual({});
  expect(writes).toEqual([]);
  await ewa.page.close();
});

/** Actions on the household as a whole or on what the person adds as their own; nobody's account in particular. */
const HOUSEHOLD =
  /^(dodaj wypłatę|dodaj koszt|usuń regułę .+|dodaj (kategorię|rachunek|transakcję|kredyt|firmę|stały rachunek|hasło)|nowa (koperta|skarbonka)|wgraj (wyciąg|plik|plik od maklera)|importuj wyciąg|zapisz|zapisz (stratę|kredyt)|porównaj|zmień|zmień fundusz rynku|ustal plan|przypisz|popraw|ukryj zakup…)$/i;

const ALL_FEATURES = {
  saving: true,
  investing: true,
  loans: true,
  reports: true,
  tax: true,
  business: true,
  chat: true,
};

test("a manager finds no change to another adult's own account or loan on any screen", async ({
  browser,
  page,
}) => {
  test.setTimeout(180_000);
  const [loan, ...more] = await seed(page);
  const views = [...VIEWS, loan, ...more];
  const jan = await join(browser, page, 'manager', 'Jan');
  await jan.page.request.patch('/api/layout/features', { data: ALL_FEATURES });

  const own: Record<string, RegExp> = {
    '/transactions/accounts': /^Ustaw saldo: /,
    [more.find((v) => v.includes('operation='))!]: /^Usuń operację$/,
    '/import': /^Cofnij$/,
    [loan]: /^Edytuj$/,
    [more.find((v) => v.includes('view=terms'))!]: /^Usuń kredyt$/,
    '/loans': /^Usuń kredyt .+/,
  };
  for (const [url, action] of Object.entries(own)) {
    await settle(page, url);
    expect(await writeActions(page), `the owner changes on ${url}`).toContainEqual(
      expect.stringMatching(action),
    );
  }
  const refused: string[] = [];
  jan.page.on('response', (r) => {
    if (r.status() === 403) refused.push(`${r.request().method()} ${r.url()}`);
  });
  const left: Record<string, string[]> = {};
  for (const url of views) {
    await settle(jan.page, url);
    const found = (await writeActions(jan.page)).filter((a) => !HOUSEHOLD.test(a));
    if (found.length) left[url] = found;
  }
  expect(left).toEqual({});
  expect(refused).toEqual([]);
  await jan.page.close();
});

test('a manager changes their own loan and only looks at the loan of another adult @phone', async ({
  browser,
  page,
}) => {
  await signUp(page);
  const terms = {
    bank: 'Bank Przykład',
    amount: 300_000,
    firstDue: '2024-01-15',
    months: 240,
    rate: 7,
    kind: 'equal',
    rateType: 'fixed',
  };
  const olas = await (
    await page.request.post('/api/loans', { data: { ...terms, name: 'Kredyt Oli' } })
  ).json();
  const jan = await join(browser, page, 'manager', 'Jan');
  await jan.page.request.patch('/api/layout/features', { data: ALL_FEATURES });
  const jans = await (
    await jan.page.request.post('/api/loans', { data: { ...terms, name: 'Kredyt Jana' } })
  ).json();
  const list = await (await jan.page.request.get('/api/loans')).json();
  expect(list.map((l: { name: string; canChange: boolean }) => [l.name, l.canChange])).toEqual([
    ['Kredyt Oli', false],
    ['Kredyt Jana', true],
  ]);

  await jan.page.goto(`/loans/${jans.id}`);
  await expect(jan.page.getByRole('heading', { name: 'Kredyt Jana' })).toBeVisible();
  await expect(jan.page.getByRole('link', { name: 'Edytuj' })).toBeVisible();
  await loanView(jan.page, 'Umowa');
  await expect(jan.page.getByRole('button', { name: 'Usuń kredyt' })).toBeVisible();

  await jan.page.goto(`/loans/${olas.id}?view=terms`);
  await expect(jan.page.getByRole('heading', { name: 'Kredyt Oli' })).toBeVisible();
  await expect(jan.page.getByRole('link', { name: 'Edytuj' })).toHaveCount(0);
  await expect(jan.page.getByRole('button', { name: /Nadpłata|Usuń kredyt/ })).toHaveCount(0);

  await jan.page.goto(`/loans/${olas.id}/edit`);
  await expect(jan.page.getByText('Ten kredyt zmienia tylko osoba, która go dodała.')).toBeVisible();
  await expect(jan.page.getByRole('button', { name: /Zapisz/ })).toHaveCount(0);
  await jan.page.getByRole('link', { name: 'Wróć do kredytu' }).click();
  await expect(jan.page).toHaveURL(new RegExp(`/loans/${olas.id}$`));
  expect((await jan.page.request.delete(`/api/loans/${olas.id}`)).status()).toBe(403);
  await jan.page.close();
});

test('only the owner changes the role of a child, with the password', async ({ browser, page }) => {
  await signUp(page);
  const jan = await join(browser, page, 'manager', 'Jan');
  const kuba = await join(browser, page, 'child', 'Kuba');
  const promote = (p: Page, data: Record<string, unknown>) =>
    p.request.patch(`/api/household/members/${kuba.id}`, { data });

  expect((await promote(jan.page, { role: 'viewer', password: 'correct-horse' })).status()).toBe(403);
  const bare = await promote(page, { role: 'viewer' });
  expect(bare.status()).toBe(400);
  expect((await bare.json()).fields).toHaveProperty('password');
  expect((await promote(page, { role: 'viewer', password: 'wrong-horse' })).status()).toBe(403);
  expect((await (await kuba.page.request.get('/api/auth/me')).json()).role).toBe('child');

  await page.goto('/household');
  await page.getByLabel('Rola: Kuba').selectOption({ label: 'Tylko podgląd' });
  const dialog = page.getByRole('dialog', { name: /Zmienić rolę dziecka: Kuba/ });
  await dialog.getByLabel('Twoje hasło').fill('correct-horse');
  await dialog.getByRole('button', { name: 'Zmień rolę' }).click();
  await expect(page.getByText('Kuba: Tylko podgląd.')).toBeVisible();
  expect((await (await kuba.page.request.get('/api/auth/me')).json()).role).toBe('viewer');
  expect((await promote(page, { role: 'child' })).status()).toBe(204);
  await jan.page.close();
  await kuba.page.close();
});

test('a grown-up child sees the accounts as their owners set for new people', async ({ browser, page }) => {
  await signUp(page);
  const jan = await join(browser, page, 'manager', 'Jan');
  const kuba = await join(browser, page, 'child', 'Kuba');
  await page.request.put('/api/household/default', { data: { defaultLevel: 'balance' } });
  const olas = (await (await uploadBank(page.request, mbankFile([['2026-12-01', 'Ola', '', -1]]))).json())
    .accountId;
  const jans = (
    await (
      await uploadBank(
        jan.page.request,
        mbankFile([['2026-12-01', 'Jan', '', -2]], '22 1140 2004 0000 3002 0000 0002'),
      )
    ).json()
  ).accountId;
  await page.request.put('/api/household/visibility', {
    data: { kind: 'bank', id: olas, userId: kuba.id, level: 'hidden' },
  });
  const levels = async () => {
    const v = await (await page.request.get('/api/household/visibility')).json();
    const of = (id: number) =>
      v.accounts
        .find((a: { id: number }) => a.id === id)
        .levels.find((l: { userId: number }) => l.userId === kuba.id).level;
    return [of(olas), of(jans)];
  };
  expect(await levels()).toEqual(['hidden', 'hidden']);

  const r = await page.request.patch(`/api/household/members/${kuba.id}`, {
    data: { role: 'manager', password: 'correct-horse' },
  });
  expect(r.status()).toBe(204);
  expect(await levels()).toEqual(['balance', 'full']);
  const seen = (await (await kuba.page.request.get('/api/bank/accounts')).json()).map(
    (a: { id: number }) => a.id,
  );
  expect(seen).toEqual(expect.arrayContaining([olas, jans]));
  await jan.page.close();
  await kuba.page.close();
});

test('the household goes only to a successor with access whom the owner names', async ({ browser, page }) => {
  await signUp(page);
  const jan = await join(browser, page, 'manager', 'Jan');
  const ewa = await join(browser, page, 'viewer', 'Ewa');
  await page.request.post(`/api/household/members/${jan.id}/revoke`);
  const leave = (data: Record<string, unknown>) =>
    page.request.post('/api/auth/delete', { data: { password: 'correct-horse', ...data } });

  const none = await leave({});
  expect(none.status()).toBe(400);
  expect((await none.json()).message).toBe('Wskaż osobę, która przejmie dom.');
  expect((await leave({ successor: jan.id })).status()).toBe(400);
  expect((await (await page.request.get('/api/auth/me')).json()).role).toBe('owner');

  await page.goto('/settings/account');
  await page.getByRole('button', { name: 'Usuń konto…' }).click();
  const dialog = page.getByRole('dialog', { name: 'Na pewno usunąć konto?' });
  const heir = dialog.getByLabel('Kto przejmie dom');
  await expect(heir.locator('option')).toHaveText(['Wybierz osobę', 'Ewa']);
  await heir.selectOption({ label: 'Ewa' });
  await dialog.getByLabel('Hasło').fill('correct-horse');
  await dialog.getByRole('button', { name: 'Usuń konto na zawsze' }).click();
  await expect(page).toHaveURL(/sign-in/);
  expect((await (await ewa.page.request.get('/api/auth/me')).json()).role).toBe('owner');
  await jan.page.close();
  await ewa.page.close();
});

test('only adults get the table of who sees which account @phone', async ({ browser, page }) => {
  await signUp(page);
  const ewa = await join(browser, page, 'viewer', 'Ewa');
  const kuba = await join(browser, page, 'child', 'Kuba');
  expect((await ewa.page.request.get('/api/household/visibility')).status()).toBe(200);
  expect((await kuba.page.request.get('/api/household/visibility')).status()).toBe(403);

  await ewa.page.goto('/household');
  await expect(ewa.page.getByRole('heading', { name: 'Kto widzi które konto' })).toBeVisible();
  await kuba.page.goto('/household');
  await expect(kuba.page.getByRole('heading', { name: /Domownicy i prywatność/ })).toBeVisible();
  await expect(kuba.page.getByRole('heading', { name: 'Nowe konta domyślnie' })).toBeVisible();
  await expect(kuba.page.getByRole('heading', { name: 'Kto widzi które konto' })).toHaveCount(0);
  await ewa.page.close();
  await kuba.page.close();
});

test('a role that only looks gets no tool that writes, whatever its token', async ({
  browser,
  page,
  baseURL,
}) => {
  await signUp(page);
  const owner = await mcp(baseURL!, await apiToken(page.request));
  const names = async (c: Awaited<ReturnType<typeof mcp>>) =>
    (await c.client.listTools()).tools.map((t) => t.name);
  expect(await names(owner)).toContain('add_cash_transaction');
  for (const role of ['viewer', 'child'] as const) {
    const p = await join(browser, page, role, role);
    const agent = await mcp(baseURL!, await apiToken(p.page.request, 'write'));
    const tools = await names(agent);
    expect(tools).toContain('list_bank_accounts');
    for (const w of ['create_account', 'add_transactions', 'add_cash_transaction', 'move_envelope_plan'])
      expect(tools, `${role} ${w}`).not.toContain(w);
    await agent.client.close();
    await p.page.close();
  }
  await owner.client.close();
});
