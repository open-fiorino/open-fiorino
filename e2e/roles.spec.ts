import { randomUUID } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import {
  apiToken,
  confirmIt,
  headerAction,
  proofRunsOut,
  mbankFile,
  mcp,
  type Role,
  signUp,
  uploadBank,
} from './helpers';
import { SCREENS } from './seed';
import { onDay } from './on-day';
import { test as onSeeded } from './seeded';

/** Labels of actions that change household data; personal settings and agent keys are allowed. */
const WRITE =
  /^(\+\s*)?(dodaj|zapisz|usuń|wgraj|importuj|zaimportuj|utwórz|załóż|nowa|nowy|przenieś|skopiuj|edytuj|zmień|popraw|zaproś|odbierz|przywróć|ukryj|odkryj|nadpłata|dołóż|ustal|ustaw|przypisz|przyjmij|zatwierdź|odrzuć|cofnij|podziel|wpłać|zaznacz|oznacz|wskaż|sprawdź teraz|porównaj|rozpocznij|zacznij)(?=[\s…:]|$)/i;
const PERSONAL =
  /^(zapisz zmiany w profilu|zmień hasło|zmień e-mail|zmień adres|utwórz klucz|nowy klucz|usuń klucz|usuń konto|wyloguj|dodaj aplikację|wyłącz|włącz|zapisz układ|przywróć domyślny|przywróć układ domyślny|wyślij|nowa rozmowa|usuń rozmowę|cofnij zgodę|dodaj przypomnienie|dodaj do kalendarza|dodaj alert|usuń alert|ukryj kwoty)/i;

/** What an importer may do: upload, take back own uploads, keep a mailbox, own tax settings and own privacy. */
const IMPORTER =
  /^(wgraj (wyciąg|plik|plik od maklera|historię do pit-38)|importuj wyciąg|dodaj hasło|usuń regułę ukrywania|ukryj zakup…|zapisz|zapisz (stratę|datę)|dodaj stratę.*|cofnij|sprawdź teraz|porównaj)$/i;

/** Data an importer may download, by screen. */
const FILES: Record<string, string[]> = {
  '/settings/account': ['/api/account/export'],
  '/reports': ['/api/reports//csv'],
  '/tax': ['/api/tax/pit38//csv'],
};
const asViewer = onSeeded.extend({ storageState: async ({ guests }, use) => use(guests.viewer) });
const asImporter = onSeeded.extend({ storageState: async ({ guests }, use) => use(guests.importer) });
/** Files of the tax year are offered for a year with checked rules (apps/api/src/tax). */
const asImporterInTaxYear = onDay('2026-12-20', onSeeded).extend({
  storageState: async ({ guests }, use) => use(guests.importer),
});

const mail = () => `${randomUUID()}@example.com`;

async function join(browser: Browser, owner: Page, role: Role, name: string) {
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
        // Rules and moments have names like "Pierwsza nadpłata"; a tap on one only shows it.
        .filter((e) => !e.closest('app-crest-page li'))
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

/** Links that give a file with data. */
const downloads = (page: Page) =>
  page.locator('a[download]').evaluateAll((els) => els.map((e) => e.getAttribute('href') ?? ''));

async function settle(page: Page, url: string) {
  await page.goto(url);
  await page.waitForLoadState('networkidle');
  await shown(page);
}

const shown = (page: Page) => expect(page.locator('ui-skeleton')).toHaveCount(0);

onSeeded(
  'the administrator has actions that write, so the two lists below have something to miss',
  async ({ page, open }) => {
    const own: Record<string, RegExp> = {
      '/transactions': /^Dodaj transakcję$/,
      '/envelopes': /^Nowa koperta$/,
      '/bills': /^Dodaj stałą płatność$/,
      '/investments/operations?operation={typed}': /^Usuń operację$/,
      '/import': /^Cofnij$/,
      '/loans/{loan}': /^Edytuj$/,
      '/loans/{loan}?view=terms': /^Usuń kredyt$/,
      '/loans': /^Dodaj kredyt$/,
    };
    for (const [url, action] of Object.entries(own)) {
      await open(url);
      await shown(page);
      expect(await writeActions(page), url).toContainEqual(expect.stringMatching(action));
    }
  },
);

for (const view of SCREENS) {
  asViewer(
    `a person who only looks finds nothing that writes and no download on ${view}`,
    async ({ page, open }) => {
      const writes: string[] = [];
      page.on('request', (r) => {
        if (r.method() !== 'GET' && r.url().includes('/api/')) writes.push(`${r.method()} ${r.url()}`);
      });
      await open(view);
      await shown(page);
      expect([...(await writeActions(page)), ...(await downloads(page))]).toEqual([]);
      expect(writes).toEqual([]);
    },
  );

  (view === '/tax' ? asImporterInTaxYear : asImporter)(
    `an importer finds nothing to edit or remove on ${view}`,
    async ({ page, open }) => {
      const refused: string[] = [];
      page.on('response', (r) => {
        if (r.status() === 403) refused.push(`${r.request().method()} ${r.url()}`);
      });
      await open(view);
      await shown(page);
      expect((await writeActions(page)).filter((a) => !IMPORTER.test(a))).toEqual([]);
      expect(refused).toEqual([]);
      const files = (await downloads(page)).map((f) => f.replace(/[?].*|\d{4}/g, ''));
      expect(files).toEqual(FILES[view.split('?')[0]!] ?? []);
    },
  );
}

test('a person who only looks sees the shops of an envelope and words outside them without adding and removing', async ({
  browser,
  page,
}) => {
  await signUp(page);
  const r = page.request;
  await uploadBank(r, mbankFile([['2026-12-01', 'Premia', 'Firma Przykład', 100]]));
  const { items } = await (await r.get('/api/bank/transactions')).json();
  const categories: { id: number; name: string }[] = await (await r.get('/api/bank/categories')).json();
  await r.patch(`/api/bank/transactions/${items[0].id}`, {
    data: { categoryId: categories.find((c) => c.name === 'Wynagrodzenie')!.id, rule: 'premia' },
  });
  const { id } = await (
    await r.post('/api/envelopes', { data: { month: '2026-12', name: 'Hobby', amount: 10 } })
  ).json();
  await r.post(`/api/envelopes/${id}/shops`, { data: { word: 'modele' } });
  const ewa = await join(browser, page, 'viewer', 'Ewa');
  for (const [p, changes] of [
    [page, 1],
    [ewa.page, 0],
  ] as const) {
    await p.goto(`/envelopes?month=2026-12&envelope=${id}`);
    const dialog = p.getByRole('dialog');
    await dialog.getByRole('button', { name: changes ? 'Zmień' : 'Co tu trafia samo' }).click();
    await expect(dialog.getByText('modele')).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Usuń: modele' })).toHaveCount(changes);
    await expect(dialog.getByLabel('Sklep albo słowo z opisu')).toHaveCount(changes);

    await settle(p, '/savings');
    await expect(p.getByRole('button', { name: /^Hobby/ })).toContainText(/Wraca do puli\s*1$/);
    await p.getByRole('button', { name: /^Słowa spoza kopert/ }).click();
    const word = p.getByRole('dialog').locator('app-rules-list').getByRole('listitem');
    await expect(word).toContainText('„premia” → Wynagrodzenie');
    await expect(word.getByRole('button')).toHaveCount(changes);
  }
  await ewa.page.close();
});

test('an importer uploads, takes back only own uploads, and decides who sees what is theirs', async ({
  browser,
  page,
}) => {
  await signUp(page);
  const file = (number: string, title: string) => mbankFile([['2026-12-01', title, '', -10]], number);
  const olas = await (await uploadBank(page.request, file('11 1140 2004 0000 3002 0000 0001', 'Ola'))).json();
  const jan = await join(browser, page, 'importer', 'Jan');
  const j = jan.page.request;
  const jans = await (await uploadBank(j, file('22 1140 2004 0000 3002 0000 0002', 'Jan'))).json();
  expect(jans.accountId).not.toBe(olas.accountId);

  expect((await uploadBank(j, file('11 1140 2004 0000 3002 0000 0001', 'Inny'))).status()).toBe(403);
  const theirs = await j.delete(`/api/imports/${olas.id}`);
  expect(theirs.status()).toBe(403);
  const list = (await (await j.get('/api/imports')).json()).items;
  expect(list.map((u: { id: number; canChange: boolean }) => [u.id, u.canChange])).toEqual([
    [jans.id, true],
    [olas.id, false],
  ]);

  // By hand nothing, also on the own account.
  const [tx] = (await (await j.get(`/api/bank/transactions?account=${jans.accountId}`)).json()).items;
  expect(tx).toMatchObject({ canChange: false, canHide: true });
  const edit = await j.patch(`/api/bank/transactions/${tx.id}`, { data: { note: 'x' } });
  expect(edit.status()).toBe(403);
  expect((await edit.json()).message).toContain('importować i pobierać dane');

  // Privacy: the purchase in its window, the account in the table.
  const me = await (await page.request.get('/api/auth/me')).json();
  await jan.page.goto(`/transactions?account=${jans.accountId}`);
  await jan.page.getByRole('button', { name: 'Szczegóły: Jan', exact: true }).click();
  const panel = jan.page.getByRole('dialog', { name: 'Transakcja' });
  await expect(panel.getByRole('button', { name: /Usuń|Podziel/ })).toHaveCount(0);
  await panel.getByRole('group', { name: 'Kto widzi' }).getByLabel('Test').uncheck();
  await panel.getByRole('button', { name: 'Zapisz' }).click();
  await expect(panel).toBeHidden();
  const seen = (await (await page.request.get(`/api/bank/transactions?account=${jans.accountId}`)).json())
    .items;
  expect(seen[0].description).toBe('Wydatki osobiste: Jan');
  const level = (id: number) =>
    j.put('/api/household/visibility', { data: { kind: 'bank', id, userId: me.id, level: 'hidden' } });
  expect((await level(jans.accountId)).status()).toBe(204);
  expect((await level(olas.accountId)).status()).toBe(403);

  expect((await j.delete(`/api/imports/${jans.id}`)).status()).toBe(204);
  await jan.page.close();
});

test('an administrator changes and removes what another adult has, but not who sees it @phone', async ({
  browser,
  page,
}) => {
  await signUp(page);
  const ela = await join(browser, page, 'owner', 'Ela');
  const jan = await join(browser, page, 'owner', 'Jan');
  const terms = { amount: 300_000, firstDue: '2024-01-15', months: 240, rate: 7, kind: 'equal' };
  const loan = await (
    await jan.page.request.post('/api/loans', { data: { ...terms, name: 'Kredyt Jana' } })
  ).json();
  const bank = await (
    await uploadBank(
      jan.page.request,
      mbankFile([
        ['2026-12-01', 'Zegarek', '', -10],
        ['2026-12-02', 'Chleb', '', -5],
      ]),
    )
  ).json();
  const account = bank.accountId;
  const [, watch] = (await (await jan.page.request.get(`/api/bank/transactions?account=${account}`)).json())
    .items;
  await jan.page.request.put(`/api/bank/transactions/${watch.id}/privacy`, {
    data: { hiddenFrom: [ela.id], until: null },
  });
  // The rest does not change anything, whatever the owner of the account may do.
  const demoted = await page.request.patch(`/api/household/members/${jan.id}`, {
    data: { role: 'importer' },
  });
  expect(demoted.status()).toBe(204);
  expect((await jan.page.request.delete(`/api/loans/${loan.id}`)).status()).toBe(403);

  const e = ela.page.request;
  expect((await e.patch(`/api/bank/accounts/${account}`, { data: { name: 'Konto Jana' } })).status()).toBe(
    204,
  );
  await ela.page.goto(`/loans/${loan.id}/edit`);
  await ela.page.getByLabel('Nazwa').fill('Mieszkanie Jana');
  await ela.page.getByRole('button', { name: 'Zapisz zmiany' }).click();
  await expect(ela.page.getByRole('heading', { name: 'Mieszkanie Jana' })).toBeVisible();

  // The purchase hidden from Ela stays hidden, and the window says there may be such ones.
  expect((await e.delete(`/api/bank/transactions/${watch.id}`)).status()).toBe(404);
  await ela.page.goto('/accounts');
  await ela.page.getByRole('link', { name: 'Konto Jana' }).click();
  await (await headerAction(ela.page, 'Usuń konto')).click();
  const dialog = ela.page.getByRole('dialog');
  await expect(dialog.getByText('Zniknie: 2 transakcje.')).toBeVisible();
  await expect(dialog.getByText(/mogą być też zakupy, których nie widzisz/)).toBeVisible();
  await dialog.getByRole('button', { name: 'Usuń konto' }).click();
  await expect(ela.page.getByText(/usunięte\. Możesz to cofnąć/)).toBeVisible();
  await ela.page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(ela.page.getByRole('link', { name: 'Konto Jana' })).toBeVisible();
  const [back] = (await (await jan.page.request.get(`/api/bank/transactions?q=zegarek`)).json()).items;
  expect(back.privacy.from).toEqual([{ id: ela.id, name: 'Ela' }]);
  for (const url of [`loans/${loan.id}`, `loans/${loan.id}/restore`])
    expect(
      (url.endsWith('restore') ? await e.post(`/api/${url}`) : await e.delete(`/api/${url}`)).status(),
    ).toBe(204);

  // Who sees the account is Jan's to say; balance only cannot be changed, hidden does not exist.
  const share = (r: typeof e, level: string) =>
    r.put('/api/household/visibility', { data: { kind: 'bank', id: account, userId: ela.id, level } });
  expect((await share(e, 'full')).status()).toBe(403);
  expect((await share(jan.page.request, 'balance')).status()).toBe(204);
  const only = await e.delete(`/api/bank/accounts/${account}`);
  expect(only.status()).toBe(403);
  expect((await only.json()).message).toContain('Widzisz tylko saldo');
  expect((await share(jan.page.request, 'hidden')).status()).toBe(204);
  expect((await e.delete(`/api/bank/accounts/${account}`)).status()).toBe(404);
  await ela.page.close();
  await jan.page.close();
});

test('only an administrator makes a child account an adult one, after a proof', async ({ browser, page }) => {
  await signUp(page);
  const jan = await join(browser, page, 'importer', 'Jan');
  const kuba = await join(browser, page, 'child', 'Kuba');
  const promote = (p: Page, data: Record<string, unknown>) =>
    p.request.patch(`/api/household/members/${kuba.id}`, { data });

  expect((await promote(jan.page, { role: 'viewer' })).status()).toBe(403);
  await proofRunsOut(page.request);
  const bare = await promote(page, { role: 'viewer' });
  expect(bare.status()).toBe(403);
  expect((await bare.json()).code).toBe('auth.confirm');
  expect((await (await kuba.page.request.get('/api/auth/me')).json()).role).toBe('child');

  await page.goto('/household');
  const kid = page.getByRole('listitem').filter({ hasText: 'Kuba' }).getByLabel('Konto dziecka');
  await expect(page.getByLabel('Rola: Kuba').locator('option:checked')).toHaveText('Tylko odczyt');
  // The switch goes back when the window is closed, with a key too.
  await kid.uncheck();
  await expect(page.getByRole('dialog', { name: 'Potwierdź, że to Ty' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(kid).toBeChecked();
  await kid.uncheck();
  await confirmIt(page);
  const dialog = page.getByRole('dialog', { name: /Zmienić rolę dziecka: Kuba/ });
  await dialog.getByRole('button', { name: 'Anuluj' }).click();
  await expect(kid).toBeChecked();
  await kid.uncheck();
  await dialog.getByRole('button', { name: 'Zmień rolę' }).click();
  await expect(page.locator('main').getByText('Kuba: Tylko odczyt.')).toBeVisible();
  expect((await (await kuba.page.request.get('/api/auth/me')).json()).role).toBe('viewer');
  await kid.check();
  await expect(page.getByText('Kuba: Tylko odczyt, konto dziecka.')).toBeVisible();
  expect((await (await kuba.page.request.get('/api/auth/me')).json()).role).toBe('child');
  await jan.page.close();
  await kuba.page.close();
});

test('a grown-up child sees the accounts as their owners set for new people', async ({ browser, page }) => {
  await signUp(page);
  const jan = await join(browser, page, 'importer', 'Jan');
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
    data: { role: 'importer' },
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
  const jan = await join(browser, page, 'importer', 'Jan');
  const ewa = await join(browser, page, 'viewer', 'Ewa');
  await page.request.post(`/api/household/members/${jan.id}/revoke`);
  const leave = (data: Record<string, unknown>) => page.request.post('/api/auth/delete', { data });

  const none = await leave({});
  expect(none.status()).toBe(400);
  expect((await none.json()).message).toBe('Wskaż osobę, która przejmie dom.');
  expect((await leave({ successor: jan.id })).status()).toBe(400);
  expect((await (await page.request.get('/api/auth/me')).json()).role).toBe('owner');

  await page.goto('/settings/account');
  await page.getByRole('button', { name: 'Usuń konto', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Na pewno usunąć konto?' });
  const heir = dialog.getByLabel('Kto przejmie dom');
  await expect(heir.locator('option')).toHaveText(['Wybierz osobę', 'Ewa']);
  await heir.selectOption({ label: 'Ewa' });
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
