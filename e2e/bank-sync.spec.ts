import AxeBuilder from '@axe-core/playwright';
import { type Browser, expect, type Page, test } from '@playwright/test';
import { bankTx, FakeEnableBanking } from '../apps/api/src/testing/enable-banking-server';
import { mbankFile, noSidewaysScroll, signUp, uploadBank } from './helpers';
import { ownServer } from './own-server';

// Each test starts a server of its own; one after another they leave the test database connections for the rest.
test.describe.configure({ mode: 'default' });

const ADDRESS = 'https://openfiorino.example.com';
const RETURN = `${ADDRESS}/import/bank`;
const SCREEN = '/import?source=connect';
const NUMBER = '61109010140000071219812874';
type Server = Awaited<ReturnType<typeof ownServer>>;

interface Info {
  appId: string | null;
  connections: {
    id: number;
    error: string | null;
    fetchedAt: string | null;
    automatic: boolean;
    expired: boolean;
    accounts: { id: number; accountId: number | null; accountName: string | null }[];
  }[];
}
const info = async (page: Page) => (await (await page.request.get('/api/bank-sync')).json()) as Info;
const names = async (page: Page) =>
  (
    (await (await page.request.get('/api/bank/transactions?pageSize=100')).json()) as {
      items: { description: string }[];
    }
  ).items
    .map((t) => t.description)
    .sort();

/** Days of a month back, as `mbankFile` takes them. */
const day = (back: number) => new Date(Date.now() - back * 86_400_000).toISOString().slice(0, 10);

async function world(label: string, env: Record<string, string> = {}) {
  const bank = new FakeEnableBanking();
  await bank.start();
  bank.returnTo = RETURN;
  bank.accounts = [
    {
      hash: 'main',
      account_id: { iban: `PL${NUMBER}` },
      product: 'Konto osobiste',
      transactions: [
        bankTx('m1', 1, -20, 'Sklep Przykład', 'Zakupy spożywcze'),
        bankTx('m2', 1, -20, 'Sklep Przykład', 'Zakupy drugie'),
        bankTx('m3', 3, 5200, 'Firma Przykład', 'Wynagrodzenie'),
        bankTx(null, 0, -99, 'Hotel', 'Blokada na karcie', { status: 'PDNG' }),
      ],
      balances: [{ balance_type: 'ITBD', balance_amount: { currency: 'PLN', amount: '6160.00' } }],
    },
    {
      hash: 'savings',
      product: 'Oszczędności',
      cash_account_type: 'SVGS',
      transactions: [bankTx('s1', 2, 1.5, 'Bank', 'Odsetki')],
      balances: [],
    },
  ];
  const server = await ownServer(label, { FAKE_BANKS: bank.url, PUBLIC_URL: ADDRESS, ...env });
  bank.landing = `${server.baseURL}/import/bank`;
  const stop = async () => {
    await server.stop();
    await bank.stop();
  };
  return { bank, server, stop };
}

async function person(browser: Browser, server: Server) {
  const page = await (await browser.newContext({ baseURL: server.baseURL, locale: 'pl-PL' })).newPage();
  await signUp(page);
  return page;
}

const keyFile = (bank: FakeEnableBanking, key = bank.privateKey) => ({
  name: `${bank.appId}.pem`,
  mimeType: 'application/x-pem-file',
  buffer: Buffer.from(key),
});

async function giveKey(page: Page, bank: FakeEnableBanking) {
  await page.goto(SCREEN);
  await page.locator('app-bank-key input[type=file]').setInputFiles(keyFile(bank));
  await expect(page.getByLabel('Application ID')).toHaveValue(bank.appId);
  await page.getByText('Zgadzam się, że dane kont').click();
  await page.getByRole('button', { name: 'Zapisz', exact: true }).click();
}

async function goToBank(page: Page) {
  await page.getByLabel('Bank', { exact: true }).selectOption('Bank Testowy');
  await page.getByRole('button', { name: 'Przejdź do banku' }).click();
}

/** The same without the screen: a key, a consent, both accounts as new ones, and the first fetch. */
async function connected(page: Page, bank: FakeEnableBanking) {
  const r = page.request;
  const key = { appId: bank.appId, privateKey: bank.privateKey, agreed: true };
  expect((await r.put('/api/bank-sync/key', { data: key })).status()).toBe(204);
  const { id } = await consent(page, bank);
  const { accounts } = (await info(page)).connections[0]!;
  const to = accounts.map((a) => ({ id: a.id, to: 'new', name: `Konto ${a.id}` }));
  const put = await r.put(`/api/bank-sync/connections/${id}/accounts`, { data: { accounts: to } });
  expect(put.status(), await put.text()).toBe(204);
  return { id, first: await fetchNow(page, id) };
}
async function consent(page: Page, bank: FakeEnableBanking) {
  const start = await page.request.post('/api/bank-sync/start', { data: { bank: 'Bank Testowy' } });
  const state = new URL((await start.json()).url).searchParams.get('state')!;
  const done = await page.request.post('/api/bank-sync/finish', { data: { state, code: bank.code() } });
  expect(done.ok(), await done.text()).toBe(true);
  return (await done.json()) as { id: number; waiting: boolean };
}
const fetchNow = async (page: Page, id: number) =>
  (await (await page.request.post(`/api/bank-sync/connections/${id}/fetch`)).json()) as {
    rowsNew: number;
    rowsDup: number;
    error: string | null;
  };

test('from the key to transactions, and a second fetch adds nothing @phone', async ({ browser }, info_) => {
  test.setTimeout(90_000);
  const { bank, server, stop } = await world(`banksync_${info_.project.name}`);
  try {
    const page = await person(browser, server);
    await page.setViewportSize(info_.project.use.viewport!);
    await page.goto('/import');
    await page.getByRole('button', { name: 'Połącz z bankiem' }).click();
    await expect(page.getByText(RETURN)).toBeVisible();
    await page.getByRole('button', { name: 'Zapisz', exact: true }).click();
    await expect(
      page.getByText('Podaj', { exact: false }).or(page.getByText('Uzupełnij')).first(),
    ).toBeVisible();
    await page.locator('app-bank-key input[type=file]').setInputFiles(keyFile(bank));
    await page.getByRole('button', { name: 'Zapisz', exact: true }).click();
    await expect(page.getByText('Zaznacz zgodę, żeby połączyć bank.')).toBeVisible();
    expect(bank.asked, 'nothing is asked before the consent').toEqual([]);

    await giveKey(page, bank);
    await goToBank(page);
    await expect(page).toHaveURL(new RegExp('/import\\?source=connect$'));
    const main = page.getByRole('group', { name: 'Konto osobiste …2874' });
    await expect(main.getByLabel('Transakcje trafią na')).toBeVisible();
    await main.getByLabel('Nazwa nowego konta').fill('Codzienne');
    await page
      .getByRole('group', { name: 'Oszczędności' })
      .getByLabel('Transakcje trafią na')
      .selectOption('skip');
    await noSidewaysScroll(page);
    await page.getByRole('button', { name: 'Zapisz i pobierz' }).click();
    const card = page.locator('app-bank-connection');
    await expect(card.locator('ui-notice')).toContainText('Dodane: 3 operacje.');
    await expect(card.locator('dl')).toContainText('Codzienne');
    await expect(card.locator('dl')).toContainText('pominięte');
    await noSidewaysScroll(page);

    // The first fetch, with the person there, asks for the longest history and proves the person is there.
    const first = bank.questions('/transactions');
    expect(first.map((q) => q.query['strategy'])).toEqual(['longest', 'longest']);
    expect(first[0]!.present).toContain('psu-ip-address');

    expect(await names(page)).toEqual(['Wynagrodzenie', 'Zakupy drugie', 'Zakupy spożywcze']);
    const [account] = await (await page.request.get('/api/bank/accounts')).json();
    expect(account).toMatchObject({ name: 'Codzienne', number: NUMBER, balance: 6160, bank: 'Bank Testowy' });

    await card.getByRole('button', { name: 'Pobierz teraz' }).click();
    await expect(card.locator('ui-notice')).toContainText('Nic nowego.');
    expect(await names(page)).toHaveLength(3);
    // Two uploads would be noise: only the fetch that brought something is on the list.
    expect((await (await page.request.get('/api/imports')).json()).total).toBe(1);

    // Taken back like an uploaded file, the whole history comes again.
    const uploads = await (await page.request.get('/api/imports')).json();
    await page.request.delete(`/api/imports/${uploads.items[0].id}`);
    expect(await names(page)).toEqual([]);
    await card.getByRole('button', { name: 'Pobierz teraz' }).click();
    await expect(card.locator('ui-notice')).toContainText('Dodane: 3 operacje.');

    await card.getByRole('button', { name: 'Odłącz bank' }).click();
    await card.getByRole('button', { name: 'Tak, odłącz bank' }).click();
    await expect(card).toHaveCount(0);
    expect([...bank.sessions.values()].map((s) => s.open)).toEqual([false]);
    await page.getByRole('button', { name: 'Usuń klucz' }).click();
    await page.getByRole('button', { name: 'Tak, usuń klucz' }).click();
    await expect(page.locator('app-bank-key')).toBeVisible();
    expect(await names(page)).toHaveLength(3);
    expect(await server.sql('SELECT 1 FROM bank_sync_keys')).toEqual([]);
  } finally {
    await stop();
  }
});

test('connecting a bank is the first, recommended way on Import and in the first run @phone', async ({
  browser,
}, info_) => {
  const { server, stop } = await world(`bankfirst_${info_.project.name}`);
  try {
    const page = await person(browser, server);
    await page.setViewportSize(info_.project.use.viewport!);
    const tiles = page.locator('app-source-tiles button');
    const check = async () => {
      await expect(tiles.first()).toHaveAccessibleName('Połącz z bankiem Polecane');
      await expect(page.getByText('Polecane')).toHaveCount(1);
      await noSidewaysScroll(page);
      const { violations } = await new AxeBuilder({ page }).include('app-source-tiles').analyze();
      expect(violations.map((v) => v.id)).toEqual([]);
    };
    await page.goto('/import');
    await check();
    await page.goto('/start');
    await page.getByRole('button', { name: /Oszczędzanie/ }).click();
    await page.getByRole('button', { name: 'Dalej' }).click();
    await expect(page.getByRole('heading', { name: 'Skąd masz plik?' })).toBeVisible();
    await check();
    // Somebody who only invests has files of a broker, not a bank.
    const only = await page.request.patch('/api/layout/features', {
      data: { saving: false, investing: true },
    });
    expect(only.ok()).toBe(true);
    await page.goto('/import');
    await expect(tiles.last()).toContainText('Inny plik');
    await expect(page.getByText('Polecane')).toHaveCount(0);
  } finally {
    await stop();
  }
});

test('a file and the bank bring one payment once, whichever comes first', async ({ browser }) => {
  test.setTimeout(90_000);
  const { bank, server, stop } = await world('banktwice');
  // The words of the file differ from the words of the bank.
  const file = mbankFile([
    [day(1), 'ZAKUP PRZY UŻYCIU KARTY', 'SKLEP 0012', -20],
    [day(1), 'ZAKUP PRZY UŻYCIU KARTY', 'SKLEP 0012', -20],
    [day(3), 'PRZELEW PRZYCHODZĄCY', 'FIRMA', 5200],
    [day(40), 'TYLKO W PLIKU', 'SKLEP', -7],
  ]);
  bank.accounts = bank.accounts.slice(0, 1);
  try {
    const early = await person(browser, server);
    const uploaded = await (await uploadBank(early.request, file)).json();
    const r = early.request;
    await r.put('/api/bank-sync/key', {
      data: { appId: bank.appId, privateKey: bank.privateKey, agreed: true },
    });
    const { id } = await consent(early, bank);
    const [link] = (await info(early)).connections[0]!.accounts;
    await r.put(`/api/bank-sync/connections/${id}/accounts`, {
      data: { accounts: [{ id: link!.id, to: uploaded.accountId }] },
    });
    expect(await fetchNow(early, id)).toEqual({ rowsNew: 0, rowsDup: 3, error: null });
    expect(await names(early)).toHaveLength(4);
    // A third equal payment of the same day is a new one, and not a question.
    bank.accounts[0]!.transactions.push(bankTx('m9', 1, -20, 'Sklep Przykład', 'Zakupy trzecie'));
    expect(await fetchNow(early, id)).toMatchObject({ rowsNew: 1, rowsDup: 3 });
    const totals = await (await r.get('/api/bank/transactions/totals')).json();
    expect(totals).toMatchObject({ expenses: 67, duplicates: 0 });
    // Removed by the person, it stays removed.
    const { items } = await (await r.get('/api/bank/transactions?q=trzecie')).json();
    await r.delete(`/api/bank/transactions/${items[0].id}`);
    expect(await fetchNow(early, id)).toMatchObject({ rowsNew: 0, rowsDup: 4 });
    expect(await (await uploadBank(r, file)).json()).toMatchObject({ rowsNew: 0, rowsDup: 4 });
  } finally {
    await stop();
  }

  const other = await world('banktwice2');
  other.bank.accounts = other.bank.accounts.slice(0, 1);
  try {
    const late = await person(browser, other.server);
    const { first } = await connected(late, other.bank);
    expect(first).toEqual({ rowsNew: 3, rowsDup: 0, error: null });
    const [account] = await (await late.request.get('/api/bank/accounts')).json();
    const saved = await uploadBank(late.request, file, { accountId: String(account.id) });
    expect(await saved.json()).toMatchObject({ rowsNew: 1, rowsDup: 3 });
    expect(await names(late)).toEqual([
      'TYLKO W PLIKU',
      'Wynagrodzenie',
      'Zakupy drugie',
      'Zakupy spożywcze',
    ]);
  } finally {
    await other.stop();
  }
});

test('an ended consent, an error of the bank and its limit say so and change no data', async ({
  browser,
}) => {
  test.setTimeout(90_000);
  const { bank, server, stop } = await world('bankerrors');
  try {
    const page = await person(browser, server);
    const { id } = await connected(page, bank);
    const before = await names(page);
    bank.accounts[0]!.transactions.push(bankTx('new', 0, -5, 'Sklep', 'Nowa'));
    const card = page.locator('app-bank-connection');
    for (const [status, error, text] of [
      [400, 'ASPSP_ERROR', 'Bank odpowiedział błędem'],
      [429, 'ASPSP_RATE_LIMIT_EXCEEDED', 'około 6 godzin'],
      [401, 'UNAUTHORIZED_ACCESS', 'nie przyjmuje tego klucza'],
      [401, 'EXPIRED_SESSION', 'Zgoda w banku już nie działa'],
    ] as const) {
      bank.errors.set('transactions', { status, error });
      await page.goto(SCREEN);
      await card.getByRole('button', { name: 'Pobierz teraz' }).click();
      await expect(card.getByRole('alert')).toContainText(text);
      expect(await names(page), error).toEqual(before);
    }
    // An error of the balance comes after the transactions, and still nothing is saved.
    bank.errors.clear();
    bank.errors.set('balances', { status: 400, error: 'ASPSP_ERROR' });
    expect((await fetchNow(page, id)).error).toContain('Bank odpowiedział błędem');
    expect(await names(page)).toEqual(before);

    // A new consent keeps the accounts joined and fetches at once.
    bank.errors.set('transactions', { status: 401, error: 'EXPIRED_SESSION' });
    await fetchNow(page, id);
    bank.errors.clear();
    await page.goto(SCREEN);
    await expect(card.getByText('Zgoda w banku wygasła')).toBeVisible();
    await card.getByRole('button', { name: 'Odnów zgodę' }).click();
    await expect(card.locator('dl')).toContainText('Dodane: 1 operacja.');
    expect(await names(page)).toEqual([...before, 'Nowa'].sort());
    expect((await info(page)).connections).toHaveLength(1);

    // No at the bank, and a way back used twice.
    bank.denied = true;
    await card.getByRole('button', { name: 'Odnów zgodę' }).click();
    await expect(page.getByText('Zgoda w banku nie została udzielona')).toBeVisible();
    bank.denied = false;
    await page.reload();
    await expect(page.getByText('Ten powrót z banku już nie działa')).toBeVisible();
    await page.getByRole('link', { name: 'Wróć do banków' }).click();
    await expect(card).toBeVisible();

    // The key is in no answer, export or log, and neither is what the provider wrote in its errors.
    const said = [
      await (await page.request.get('/api/bank-sync')).text(),
      await (await page.request.get('/api/account/export')).text(),
      server.lines.join('\n'),
    ].join('\n');
    const body = bank.privateKey.split('\n').slice(1, 3);
    for (const secret of [...body, 'BEGIN', 'Bearer', 'eyJ', ...bank.sessions.keys()])
      expect(said.includes(secret), secret.slice(0, 8)).toBe(false);
    const stored = await server.sql<{ key_secret: string }>('SELECT key_secret FROM bank_sync_keys');
    expect(stored[0]!.key_secret).toMatch(/^v1:/);

    // Another secret key of the server: the key has to be added again and the consent renewed, and that is enough.
    await server.halt();
    await server.resume({ OPENFIORINO_SECRET_KEY: 'another-e2e-key-not-a-secret-9876543210' });
    expect((await fetchNow(page, id)).error).toBeTruthy();
    const key = { appId: bank.appId, privateKey: bank.privateKey, agreed: true };
    expect((await page.request.put('/api/bank-sync/key', { data: key })).status()).toBe(204);
    expect((await fetchNow(page, id)).error).toContain('Zgoda w banku już nie działa');
    expect(await consent(page, bank)).toMatchObject({ id, waiting: false });
    expect(await fetchNow(page, id)).toMatchObject({ rowsNew: 0, error: null });
  } finally {
    await stop();
  }
});

test('without HTTPS or the secret key of the server the screen says so before anything is typed', async ({
  browser,
}) => {
  const { bank, server, stop } = await world('banknohttps', { PUBLIC_URL: 'http://192.168.1.20:4400' });
  try {
    const page = await person(browser, server);
    // Nothing recommends what cannot work here: it stays after the banks.
    const unmarked = async () => {
      await page.goto('/import');
      const names = page.locator('app-source-tiles button strong');
      await expect(names.last()).toHaveText('Inny plik');
      expect((await names.allTextContents()).slice(-3)).toEqual([
        'Połącz z bankiem',
        'Skrzynka e-mail',
        'Inny plik',
      ]);
      await expect(page.getByText('Polecane')).toHaveCount(0);
    };
    await unmarked();
    await page.goto(SCREEN);
    await expect(page.getByText('Banki odsyłają tylko pod adres z HTTPS')).toBeVisible();
    await expect(page.locator('app-bank-key')).toHaveCount(0);
    const key = { appId: bank.appId, privateKey: bank.privateKey, agreed: true };
    expect((await page.request.put('/api/bank-sync/key', { data: key })).status()).toBe(400);
    await server.halt();
    await server.resume({ PUBLIC_URL: ADDRESS, OPENFIORINO_SECRET_KEY: '' });
    await unmarked();
    await page.goto(SCREEN);
    await expect(page.getByText('nie ustawiono klucza szyfrowania')).toBeVisible();
    await expect(page.locator('app-bank-key')).toHaveCount(0);
    expect((await page.request.put('/api/bank-sync/key', { data: key })).status()).toBe(400);
    expect(bank.asked).toEqual([]);
  } finally {
    await stop();
  }
});

test('a wrong key and an application that is not ready are refused with what to do', async ({ browser }) => {
  const { bank, server, stop } = await world('bankkey');
  try {
    const page = await person(browser, server);
    const put = async (data: object) => {
      const r = await page.request.put('/api/bank-sync/key', { data });
      return `${r.status()} ${await r.text()}`;
    };
    const key = { appId: bank.appId, privateKey: bank.privateKey, agreed: true };
    expect(await put({ ...key, agreed: false })).toContain('Zaznacz zgodę');
    expect(await put({ ...key, appId: 'x' })).toContain('Wklej Application ID');
    expect(await put({ ...key, privateKey: 'abc' })).toContain('To nie jest klucz prywatny');
    expect(bank.asked).toEqual([]);
    expect(await put({ ...key, privateKey: new FakeEnableBanking().privateKey })).toContain('nie przyjmuje');
    bank.returnTo = 'https://other.example.com/import/bank';
    expect(await put(key)).toContain('brakuje adresu powrotu');
    bank.returnTo = RETURN;
    bank.active = false;
    expect(await put(key)).toContain('czeka na aktywację');
    expect((await info(page)).appId).toBeNull();
  } finally {
    await stop();
  }
});

test('nobody else sees, uses or finishes the connection of a person', async ({ browser }) => {
  test.setTimeout(90_000);
  const { bank, server, stop } = await world('bankpeople');
  try {
    const ola = await person(browser, server);
    const { id } = await connected(ola, bank);
    const link = (await info(ola)).connections[0]!.accounts[0]!;
    const { householdId } = await (await ola.request.get('/api/auth/me')).json();
    const start = async (p: Page) =>
      p.request.post('/api/bank-sync/start', { data: { bank: 'Bank Testowy' } });
    const state = new URL((await (await start(ola)).json()).url).searchParams.get('state')!;

    const stranger = await person(browser, server);
    const people: [string, Page, number][] = [['stranger', stranger, 404]];
    for (const [role, refused] of [
      ['owner', 404],
      ['importer', 404],
      ['viewer', 403],
      ['child', 403],
    ] as const) {
      const p = await person(browser, server);
      const { id: person_ } = await (await p.request.get('/api/auth/me')).json();
      await server.sql('UPDATE users SET household_id = $1, role = $2 WHERE id = $3', [
        householdId,
        role,
        person_,
      ]);
      people.push([role, p, refused]);
    }
    for (const [who, p, refused] of people) {
      const r = p.request;
      expect((await info(p)).connections, who).toEqual([]);
      const url = `/api/bank-sync/connections/${id}`;
      const assign = { accounts: [{ id: link.id, to: 'skip' }] };
      expect((await r.post(`${url}/fetch`)).status(), who).toBe(refused);
      expect((await r.put(`${url}/accounts`, { data: assign })).status(), who).toBe(refused);
      expect((await r.delete(url)).status(), who).toBe(refused);
      const finish = await r.post('/api/bank-sync/finish', { data: { state, code: bank.code() } });
      expect(finish.status(), who).toBe(refused === 403 ? 403 : 400);
      expect((await start(p)).status(), who).toBe(refused);
    }
    // The way back still belongs to Ola, and works once.
    const finish = () => ola.request.post('/api/bank-sync/finish', { data: { state, code: bank.code() } });
    expect((await finish()).status()).toBe(200);
    expect((await finish()).status()).toBe(400);

    // An account of the bank cannot be sent to an account of another home, nor two to one.
    const theirs = await (
      await stranger.request.post('/api/bank/accounts', { data: { name: 'Obce', currency: 'PLN' } })
    ).json();
    const all = (await info(ola)).connections[0]!.accounts;
    const put = (accounts: object[]) =>
      ola.request.put(`/api/bank-sync/connections/${id}/accounts`, { data: { accounts } });
    expect((await put([{ id: all[0]!.id, to: theirs.id }])).status()).toBe(404);
    expect((await put([{ id: all[0]!.id, to: all[1]!.accountId }])).status()).toBe(409);

    // Without the right to add transactions nothing more is fetched, even by the person's own connection.
    await server.sql(`UPDATE users SET role = 'viewer' WHERE household_id = $1`, [householdId]);
    expect((await ola.request.post(`/api/bank-sync/connections/${id}/fetch`)).status()).toBe(403);
  } finally {
    await stop();
  }
});

test('a connection fetches by itself every day, fails and recovers, and renewing loses no day', async ({
  browser,
}) => {
  test.setTimeout(120_000);
  const { bank, server, stop } = await world('bankdaily');
  const make = (change: string) => server.sql(`UPDATE bank_connections SET ${change}`);
  const plan = async () =>
    (
      await server.sql<{ hours: number | null; failures: number; error: string | null }>(
        `SELECT round(extract(epoch FROM next_at - now()) / 3600)::int AS hours, failures, last_error AS error
         FROM bank_connections`,
      )
    )[0]!;
  const reminders = async (page: Page) =>
    (
      (await (await page.request.get(`/api/reminders?day=${day(0)}`)).json()) as {
        due: { kind: string; text: string; action: string }[];
      }
    ).due.filter((r) => r.kind === 'bank');
  try {
    const page = await person(browser, server);
    await connected(page, bank);
    expect(await plan()).toEqual({ hours: 24, failures: 0, error: null });
    const before = await names(page);
    const add = (ref: string, back: number, title: string) =>
      bank.accounts[0]!.transactions.push(bankTx(ref, back, -7, 'Sklep', title));

    // Its time comes: nobody is there, so the bank is not told that somebody is.
    add('d1', 0, 'Dzień drugi');
    bank.asked.length = 0;
    await make(`next_at = now()`);
    await expect.poll(() => names(page)).toEqual([...before, 'Dzień drugi'].sort());
    expect(bank.questions('/transactions').every((q) => !q.present.length)).toBe(true);
    await expect.poll(plan).toEqual({ hours: 24, failures: 0, error: null });

    // A failure waits an hour, the next one longer, and a good fetch ends it.
    bank.errors.set('transactions', { status: 400, error: 'ASPSP_ERROR' });
    await make(`next_at = now()`);
    await expect.poll(plan).toEqual({ hours: 1, failures: 1, error: 'bank' });
    const asked = bank.asked.length;
    await page.waitForTimeout(1500);
    expect(bank.asked.length, 'not in a loop').toBe(asked);
    await make(`next_at = now()`);
    await expect.poll(plan).toEqual({ hours: 3, failures: 2, error: 'bank' });
    expect(await reminders(page)).toEqual([]);
    await make(`failing_since = now() - interval '3 days'`);
    expect((await reminders(page))[0]).toMatchObject({
      text: expect.stringContaining('nie udaje się pobrać'),
    });
    bank.errors.clear();
    await make(`next_at = now()`);
    await expect.poll(plan).toEqual({ hours: 24, failures: 0, error: null });
    expect(await reminders(page)).toEqual([]);

    // A week before the end there is a reminder that leads to the connection.
    await make(`valid_until = now() + interval '5 days'`);
    expect((await reminders(page))[0]).toMatchObject({ action: 'Odnów' });
    await page.goto('/dashboard');
    const row = page.locator('app-todo-card').getByRole('link', { name: /Odnów/ });
    await row.click();
    await expect(page).toHaveURL(/\/import\?source=connect$/);
    const card = page.locator('app-bank-connection');
    await expect(card).toBeVisible();

    // The bank ends the consent early: no more tries, then a new one brings the missed days once.
    bank.errors.set('transactions', { status: 401, error: 'EXPIRED_SESSION' });
    await make(`next_at = now()`);
    await expect.poll(plan).toEqual({ hours: null, failures: 1, error: 'expired' });
    bank.errors.clear();
    add('d2', 2, 'W czasie przerwy');
    await page.reload();
    await card.getByRole('button', { name: 'Odnów zgodę' }).click();
    await expect(card.locator('dl')).toContainText('Dodane: 1 operacja.');
    expect(await names(page)).toEqual([...before, 'Dzień drugi', 'W czasie przerwy'].sort());
    expect(await plan()).toEqual({ hours: 24, failures: 0, error: null });
    expect(await reminders(page)).toEqual([]);
  } finally {
    await stop();
  }
});

test('turning it off and taking the access away stop the daily fetch', async ({ browser }) => {
  test.setTimeout(90_000);
  const { bank, server, stop } = await world('bankstop');
  const due = () => server.sql(`UPDATE bank_connections SET next_at = now() - interval '1 minute'`);
  const quiet = async (page: Page) => {
    bank.asked.length = 0;
    await due();
    await page.waitForTimeout(2000);
    expect(bank.asked).toEqual([]);
  };
  try {
    const page = await person(browser, server);
    await connected(page, bank);
    // Old statements of accounts that fetch by themselves are no reminder.
    await server.sql(`UPDATE bank_tx SET date = date - 20`);
    const statements = async () =>
      (
        (await (await page.request.get(`/api/reminders?day=${day(-15)}`)).json()) as {
          due: { kind: string }[];
        }
      ).due.filter((r) => r.kind === 'statement').length;
    expect(await statements()).toBe(0);
    await page.goto(SCREEN);
    const daily = page.getByRole('checkbox', { name: 'Pobieraj codziennie' });
    await expect(daily).toBeChecked();
    await daily.click();
    await expect(page.getByText('Transakcje pobierzesz tylko przyciskiem.')).toBeVisible();
    expect(await statements()).toBe(2);
    await quiet(page);
    await daily.click();
    await expect(page.getByText('Transakcje będą się pobierać codziennie.')).toBeVisible();
    expect((await info(page)).connections[0]!.automatic).toBe(true);

    // A person who may only look, then one whose access was withdrawn.
    const me = await (await page.request.get('/api/auth/me')).json();
    await server.sql(`UPDATE users SET role = 'viewer' WHERE id = $1`, [me.id]);
    await quiet(page);
    await server.sql(`UPDATE users SET role = 'owner', disabled_at = now() WHERE id = $1`, [me.id]);
    await quiet(page);
    await server.sql(`UPDATE users SET disabled_at = NULL WHERE id = $1`, [me.id]);
    await due();
    await expect.poll(() => bank.questions('/transactions').length).toBeGreaterThan(0);
  } finally {
    await stop();
  }
});
