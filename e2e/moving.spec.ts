import AxeBuilder from '@axe-core/playwright';
import { type APIRequestContext, type Browser, expect, type Page, test } from '@playwright/test';
import {
  apiToken,
  confirmIt,
  inYears,
  joinHousehold,
  mbankFile,
  proofRunsOut,
  setLevel,
  share,
  signUp,
  sql,
  uploadBank,
} from './helpers';
import { flaws } from './flaws';
import { call } from './home';

/** A person who already has an account moves to the home that invited them. */

interface Person {
  page: Page;
  r: APIRequestContext;
  id: number;
  email: string;
  householdId: number;
}
async function person(browser: Browser, name: string): Promise<Person> {
  const page = await (await browser.newContext()).newPage();
  await signUp(page);
  const r = page.request;
  await call(r, 'PATCH', '/api/auth/me', { name });
  return { page, r, ...(await call<Omit<Person, 'page' | 'r'>>(r, 'GET', '/api/auth/me')) };
}
const invite = async (by: Person, email: string, role = 'owner') =>
  (await call<{ token: string }>(by.r, 'POST', '/api/household/invites', { email, role })).token;
const accept = (who: Person, token: string) => who.r.post(`/api/household/moving/${token}`);
const me = (p: Person) => call<{ householdId: number; role: string }>(p.r, 'GET', '/api/auth/me');

interface Tx {
  id: number;
  description: string;
  category: string | null;
  transfer: boolean;
}
const txs = async (p: Person) =>
  (await call<{ items: Tx[] }>(p.r, 'GET', '/api/bank/transactions')).items.map(
    (t) => [t.description, t.category] as const,
  );
const categories = async (p: Person) =>
  (await call<{ id: number; name: string }[]>(p.r, 'GET', '/api/bank/categories')).map((c) => c.name);

const FIRST = '11 1140 2004 0000 3002 0000 0001';
const SECOND = '11 1140 2004 0000 3002 0000 0002';
async function account(p: Person, rows: Parameters<typeof mbankFile>[0], number = FIRST): Promise<number> {
  return (await (await uploadBank(p.r, mbankFile(rows, number))).json()).accountId;
}

test('an account comes with its history and categories, hidden until its owner shows it', async ({
  browser,
}) => {
  const [jan, ola] = [await person(browser, 'Jan'), await person(browser, 'Ola')];
  const id = await account(ola, [
    ['2026-12-05', 'Wizyta', 'Przychodnia', -200],
    ['2026-12-04', 'Zakupy', 'Biedronka', -50],
  ]);
  const own = await call<{ id: number }>(ola.r, 'POST', '/api/bank/categories', { name: 'Terapia' });
  const { items } = await call<{ items: Tx[] }>(ola.r, 'GET', '/api/bank/transactions');
  const visit = items.find((t) => t.description.includes('Wizyta'))!;
  await call(ola.r, 'PATCH', `/api/bank/transactions/${visit.id}`, {
    categoryId: own.id,
    rule: 'przychodnia',
  });
  // An account of the old home with nobody's name on it is hers too, because she lives alone.
  const common = await account(ola, [['2026-12-03', 'Prąd', 'Energia', -80]], SECOND);
  await share('bank', common);
  const before = await txs(ola);
  expect(before.length).toBe(3);
  const car = await call<{ id: number }>(ola.r, 'POST', '/api/things', {
    kind: 'car',
    name: 'Auto Przykład',
    boughtOn: '2024-03-01',
    price: 43_210,
    owner: ola.id,
    values: [],
  });

  const token = await invite(jan, ola.email);
  expect(await call(ola.r, 'GET', `/api/household/moving/${token}`)).toEqual({
    role: 'owner',
    goes: { accounts: 2, loans: 0, things: 1, deposits: 0, businesses: 0 },
    alone: true,
    stays: { envelopes: 0, jars: 0, bills: 0, rules: 1 },
  });
  // Until she says yes, nothing changes for anyone.
  expect(await txs(jan)).toEqual([]);
  expect((await call<{ people: unknown[] }>(jan.r, 'GET', '/api/household')).people).toHaveLength(1);

  await proofRunsOut(ola.r);
  expect((await accept(ola, token)).status()).toBe(403);
  expect((await me(ola)).householdId).toBe(ola.householdId);
  await call(ola.r, 'POST', '/api/auth/confirm', { password: 'correct-horse' });
  expect((await accept(ola, token)).status()).toBe(204);
  expect(await me(ola)).toMatchObject({ householdId: jan.householdId, role: 'owner' });
  expect(await sql('SELECT 1 FROM households WHERE id = $1', [ola.householdId])).toEqual([]);

  expect(await txs(ola)).toEqual(before);
  expect(await categories(ola)).toContain('Terapia');
  expect(await txs(jan)).toEqual([]);
  expect(await categories(jan)).not.toContain('Terapia');
  expect((await call<{ things: unknown[] }>(jan.r, 'GET', '/api/things')).things).toEqual([]);
  expect(JSON.stringify(await call(jan.r, 'GET', '/api/reports/2026'))).not.toMatch(/43210|Auto Przykład/);
  expect((await jan.r.patch(`/api/bank/transactions/${visit.id}`, { data: { note: 'x' } })).status()).toBe(
    404,
  );
  // A rule of the new home does not sort again what came sorted.
  await call(jan.r, 'GET', '/api/bank/categories');
  expect((await accept(ola, token)).status()).toBe(404);

  // Shown: with the account comes the name of the category.
  const shown = await ola.r.put('/api/household/visibility', {
    data: { kind: 'bank', id, userId: jan.id, level: 'full' },
  });
  expect(shown.status()).toBe(204);
  expect((await txs(jan)).map(([, c]) => c)).toContain('Terapia');
  expect(await categories(jan)).toContain('Terapia');
  await call(ola.r, 'PUT', '/api/household/visibility', {
    kind: 'thing',
    id: car.id,
    userId: jan.id,
    level: 'full',
  });
  expect((await call<{ things: { name: string }[] }>(jan.r, 'GET', '/api/things')).things).toEqual([
    expect.objectContaining({ name: 'Auto Przykład' }),
  ]);
  // What she adds later is hidden too, until she changes the default.
  expect((await call<{ defaultLevel: string }>(ola.r, 'GET', '/api/household')).defaultLevel).toBe('hidden');
});

test('a category only another person knows of can be made again, and then is common', async ({ browser }) => {
  const [jan, ola] = [await person(browser, 'Jan'), await person(browser, 'Ola')];
  await account(ola, [['2026-12-05', 'Wizyta', 'Przychodnia', -200]]);
  const own = await call<{ id: number }>(ola.r, 'POST', '/api/bank/categories', { name: 'Terapia' });
  const [t] = (await call<{ items: Tx[] }>(ola.r, 'GET', '/api/bank/transactions')).items;
  await call(ola.r, 'PATCH', `/api/bank/transactions/${t!.id}`, { categoryId: own.id });
  expect((await accept(ola, await invite(jan, ola.email))).status()).toBe(204);
  const [hidden] = await sql<{ id: string }>(
    `SELECT id FROM categories WHERE household_id = $1 AND name = 'Terapia'`,
    [jan.householdId],
  );
  const made = await call<{ id: number }>(jan.r, 'POST', '/api/bank/categories', { name: 'Terapia' });
  expect(made.id).toBe(Number(hidden!.id));
  expect(await categories(jan)).toContain('Terapia');
  expect((await jan.r.post('/api/bank/categories', { data: { name: 'Terapia' } })).status()).toBe(400);
});

test('from a home of several people only what is of the person goes', async ({ browser }) => {
  const [jan, ola, ewa] = [
    await person(browser, 'Jan'),
    await person(browser, 'Ola'),
    await person(browser, 'Ewa'),
  ];
  await joinHousehold(ewa.page, ola.householdId, 'viewer');
  const mine = await account(ola, [
    ['2026-12-05', 'Na wspólne', 'Ola', -100, undefined, SECOND.replaceAll(' ', '')],
    ['2026-12-04', 'Zakupy', 'Biedronka', -50],
  ]);
  const common = await account(ola, [['2026-12-05', 'Od Oli', 'Ola', 100]], SECOND);
  await share('bank', common);
  await call(ola.r, 'POST', '/api/envelopes', {
    month: '2026-12',
    name: 'Jedzenie',
    amount: 100,
    userId: ola.id,
  });
  const loan = await call<{ id: number }>(ola.r, 'POST', '/api/loans', {
    name: 'Auto',
    bank: 'Bank',
    amount: 1000,
    firstDue: '2024-01-15',
    months: 12,
    rate: 5,
    kind: 'equal',
  });
  await sql('UPDATE loans SET account_id = $2, payer_id = $3 WHERE id = $1', [loan.id, common, ewa.id]);
  const token = await invite(jan, ola.email, 'importer');

  // The only administrator does not leave the others without one.
  const refused = await ola.r.get(`/api/household/moving/${token}`);
  expect(refused.status()).toBe(409);
  expect((await refused.json()).message).toContain('administratora');
  expect((await accept(ola, token)).status()).toBe(409);
  await sql(`UPDATE users SET role = 'owner' WHERE id = $1`, [ewa.id]);
  expect(await call(ola.r, 'GET', `/api/household/moving/${token}`)).toMatchObject({
    alone: false,
    goes: { accounts: 1, loans: 1 },
  });
  expect((await accept(ola, token)).status()).toBe(204);

  expect((await txs(ola)).map(([d]) => d).sort()).toEqual(
    expect.arrayContaining([expect.stringContaining('Na wspólne'), expect.stringContaining('Zakupy')]),
  );
  expect(await txs(ola)).toHaveLength(2);
  expect((await txs(ewa)).map(([d]) => d)).toEqual([expect.stringContaining('Od Oli')]);
  const left = await call<{ envelopes: { name: string }[] }>(ewa.r, 'GET', '/api/envelopes?month=2026-12');
  expect(left.envelopes.map((e) => e.name)).toContain('Jedzenie');
  // What was a transfer between two accounts of one home is money that left it.
  const flags = await sql<{ transfer: boolean; other: string | null }>(
    `SELECT transfer, transfer_account_id AS other FROM bank_tx WHERE account_id = ANY($1::bigint[])`,
    [[mine, common]],
  );
  expect(flags.filter((f) => f.transfer || f.other)).toEqual([]);
  expect(await sql('SELECT account_id, payer_id FROM loans WHERE id = $1', [loan.id])).toEqual([
    { account_id: null, payer_id: null },
  ]);
  expect((await call<{ people: { name: string }[] }>(ewa.r, 'GET', '/api/household')).people).toHaveLength(1);
});

test('a purchase hidden on an account that stays is not revealed by leaving', async ({ browser }) => {
  const [jan, ola, ewa] = [
    await person(browser, 'Jan'),
    await person(browser, 'Ola'),
    await person(browser, 'Ewa'),
  ];
  await joinHousehold(ewa.page, ola.householdId, 'owner');
  const common = await account(ola, [['2026-12-05', 'Prezent', 'Jubiler', -900]]);
  await share('bank', common);
  const [t] = (await call<{ items: Tx[] }>(ola.r, 'GET', '/api/bank/transactions')).items;
  await sql('INSERT INTO tx_hidden (tx_id, user_id, hidden_by) VALUES ($1, $2, $3)', [t!.id, ewa.id, ola.id]);
  expect((await accept(ola, await invite(jan, ola.email))).status()).toBe(204);
  expect(JSON.stringify(await txs(ewa))).not.toMatch(/Prezent|Jubiler/);
});

test('an invitation moves only the person it is for, who is signed in, and may be refused', async ({
  browser,
}) => {
  const [jan, ola, obcy] = [
    await person(browser, 'Jan'),
    await person(browser, 'Ola'),
    await person(browser, 'Obcy'),
  ];
  const token = await invite(jan, ola.email.toUpperCase());
  expect((await obcy.r.get(`/api/household/moving/${token}`)).status()).toBe(403);
  expect((await accept(obcy, token)).status()).toBe(403);
  expect((await obcy.r.delete(`/api/household/moving/${token}`)).status()).toBe(403);
  // The administrator is told nothing of whether the address has an account.
  expect(
    (await jan.r.post('/api/household/invites', { data: { email: jan.email, role: 'viewer' } })).status(),
  ).toBe(409);
  expect((await jan.r.get(`/api/household/moving/${token}`)).status()).toBe(403);

  expect((await ola.r.delete(`/api/household/moving/${token}`)).status()).toBe(204);
  expect((await accept(ola, token)).status()).toBe(404);
  expect((await call<{ invites: unknown[] }>(jan.r, 'GET', '/api/household')).invites).toEqual([]);
  expect((await me(ola)).householdId).toBe(ola.householdId);

  const late = await invite(jan, ola.email);
  await sql(`UPDATE invites SET expires_at = now() - interval '1 minute' WHERE email = $1`, [ola.email]);
  expect((await accept(ola, late)).status()).toBe(404);
});

test('two answers at the same moment move a person once', async ({ browser }) => {
  const [jan, ola] = [await person(browser, 'Jan'), await person(browser, 'Ola')];
  await account(ola, [['2026-12-05', 'Zakupy', 'Biedronka', -50]]);
  const token = await invite(jan, ola.email);
  const answers = await Promise.all([1, 2, 3].map(() => accept(ola, token)));
  expect(answers.filter((a) => a.status() === 204)).toHaveLength(1);
  expect(await txs(ola)).toHaveLength(1);
});

test('people of the new home stay behind the levels they chose, and tokens follow the person', async ({
  browser,
}) => {
  const [jan, ola] = [await person(browser, 'Jan'), await person(browser, 'Ola')];
  await call(jan.r, 'PUT', '/api/household/default', { defaultLevel: 'hidden' });
  await account(jan, [['2026-12-05', 'Tajne Jana', 'Sklep', -5]]);
  await apiToken(ola.r, 'write');
  expect((await accept(ola, await invite(jan, ola.email))).status()).toBe(204);
  expect(await txs(ola)).toEqual([]);
  await setLevel(
    ola.id,
    'bank',
    (await sql<{ id: number }>('SELECT max(id) AS id FROM bank_accounts WHERE user_id = $1', [jan.id]))[0]!
      .id,
    'full',
  );
  expect(await txs(ola)).toHaveLength(1);
});

test('a rule learned on a hidden account names its shop to nobody else', async ({ browser }) => {
  const [jan, ola] = [await person(browser, 'Jan'), await person(browser, 'Ola')];
  expect((await accept(ola, await invite(jan, ola.email))).status()).toBe(204);
  const id = await account(ola, [['2026-12-05', 'Wizyta', 'Przychodnia Zdrowie', -200]]);
  const [t] = (await call<{ items: Tx[] }>(ola.r, 'GET', '/api/bank/transactions')).items;
  const [c] = await call<{ id: number }[]>(ola.r, 'GET', '/api/bank/categories');
  await call(ola.r, 'PATCH', `/api/bank/transactions/${t!.id}`, { categoryId: c!.id, rule: 'zdrowie' });
  const rules = async (p: Person) =>
    (await call<{ pattern: string }[]>(p.r, 'GET', '/api/bank/rules')).map((r) => r.pattern);
  expect(await rules(ola)).toContain('zdrowie');
  expect(await rules(jan)).not.toContain('zdrowie');
  for (const [level, seen] of [
    ['balance', false],
    ['full', true],
  ] as const) {
    await setLevel(jan.id, 'bank', id, level);
    expect((await rules(jan)).includes('zdrowie'), level).toBe(seen);
  }
  // The same word from an account of his own: each keeps seeing it, also when the purchase or the account is gone.
  await setLevel(jan.id, 'bank', id, 'hidden');
  await account(jan, [['2026-12-06', 'Lek', 'Przychodnia Zdrowie', -20]], SECOND);
  const [own] = (await call<{ items: Tx[] }>(jan.r, 'GET', '/api/bank/transactions')).items;
  await setLevel(
    ola.id,
    'bank',
    (await sql<{ id: number }>('SELECT max(id) AS id FROM bank_accounts'))[0]!.id,
    'hidden',
  );
  await call(jan.r, 'PATCH', `/api/bank/transactions/${own!.id}`, { categoryId: c!.id, rule: 'zdrowie' });
  expect(await rules(jan)).toContain('zdrowie');
  expect(await rules(ola)).toContain('zdrowie');
  await call(ola.r, 'PATCH', `/api/bank/transactions/${t!.id}`, { categoryId: c!.id, rule: 'wizyta' });
  await call(ola.r, 'DELETE', `/api/bank/accounts/${id}`);
  expect(await rules(ola)).toContain('wizyta');
  expect(await rules(jan)).not.toContain('wizyta');
});

test('the page of an invitation asks a person with an account to sign in, tells what goes and moves them @phone', async ({
  browser,
  page: any,
}) => {
  const [jan, ola] = [await person(browser, 'Jan'), await person(browser, 'Ola')];
  await account(ola, [['2026-12-05', 'Zakupy', 'Biedronka', -50]]);
  await call(ola.r, 'POST', '/api/savings/jars', {
    name: 'Rower',
    target: 100,
    monthly: 10,
    due: inYears(1),
  });
  const token = await invite(jan, ola.email, 'viewer');
  const guest = await (
    await browser.newContext({ viewport: any.viewportSize(), reducedMotion: 'reduce' })
  ).newPage();
  await guest.goto(`/invite/${token}`);
  await expect(guest.getByRole('button', { name: 'Dołącz do domu' })).toBeVisible();
  await guest.getByRole('link', { name: 'Masz już konto? Zaloguj się' }).click();
  await guest.getByLabel('E-mail').fill(ola.email);
  await guest.getByLabel('Hasło').fill('correct-horse');
  await guest.getByRole('button', { name: 'Zaloguj się' }).click();

  await expect(guest).toHaveURL(new RegExp(`/invite/${token}$`));
  await expect(guest.getByRole('heading', { name: 'Jan zaprasza Cię do wspólnego domu' })).toBeVisible();
  await expect(guest.getByText('Przechodzą z Tobą (konta: 1).')).toBeVisible();
  await expect(guest.getByText(/należy tylko do niego \(skarbonki: 1\)/)).toBeVisible();
  await expect(guest.getByText(/Z rolą tylko do odczytu/)).toBeVisible();
  await expect(guest.getByRole('link', { name: 'Pobierz najpierw kopię swoich danych' })).toBeVisible();
  await guest.waitForLoadState('networkidle');
  const found: string[] = [];
  for (const width of [320, 390, 768, 1280]) {
    await guest.setViewportSize({ width, height: 900 });
    await guest.waitForTimeout(60);
    for (const f of await guest.evaluate(flaws)) found.push(`@${width}: ${f}`);
  }
  const { violations } = await new AxeBuilder({ page: guest }).analyze();
  expect([...found, ...violations.map((v) => `${v.id} ${v.nodes[0]?.target.join(' ')}`)]).toEqual([]);

  await guest.setViewportSize(any.viewportSize()!);
  await proofRunsOut(guest.request);
  await guest.getByRole('button', { name: 'Przejdź do tego domu' }).click();
  await expect((await confirmIt(guest, 'nie to haslo')).getByText(/Nieprawidłowe hasło/)).toBeVisible();
  // The same request goes on after the proof.
  await confirmIt(guest);
  await expect(guest).toHaveURL(/\/household$/);
  await expect(guest.getByText('Jan', { exact: true }).filter({ visible: true }).first()).toBeVisible();
  expect((await me(ola)).householdId).toBe(jan.householdId);
});

test('the page of an invitation takes a refusal, and tells when it is for another address', async ({
  browser,
}) => {
  const [jan, ola, obcy] = [
    await person(browser, 'Jan'),
    await person(browser, 'Ola'),
    await person(browser, 'Obcy'),
  ];
  const token = await invite(jan, ola.email);
  await obcy.page.goto(`/invite/${token}`);
  await expect(obcy.page.getByText('To zaproszenie jest dla innego adresu.', { exact: false })).toBeVisible();
  await obcy.page.getByRole('button', { name: 'Użyj innego konta' }).click();
  await expect(obcy.page.getByRole('button', { name: 'Dołącz do domu' })).toBeVisible();

  await ola.page.goto(`/invite/${token}`);
  await ola.page.getByRole('button', { name: 'Odmów' }).click();
  await expect(ola.page.getByText('Zaproszenie odrzucone. Nic się nie zmieniło.')).toBeVisible();
  expect((await me(ola)).householdId).toBe(ola.householdId);
});

test('moving keeps the way of budgeting of both homes', async ({ browser }) => {
  const [jan, ola, ewa] = [
    await person(browser, 'Jan'),
    await person(browser, 'Ola'),
    await person(browser, 'Ewa'),
  ];
  await call(ola.r, 'PUT', '/api/savings', { budget: 'none', jars: true });
  await call(jan.r, 'PUT', '/api/savings', { budget: '503020' });
  await joinHousehold(ewa.page, ola.householdId, 'viewer');
  const way = async (p: Person) =>
    (await call<{ saving: { budget: string; jars: boolean } }>(p.r, 'GET', '/api/layout')).saving;

  expect((await accept(ewa, await invite(jan, ewa.email))).ok()).toBe(true);
  expect(await way(ewa)).toEqual({ budget: '503020', jars: false, bills: true });
  expect(await way(ola)).toEqual({ budget: 'none', jars: true, bills: false });

  expect((await accept(jan, await invite(ola, jan.email))).ok()).toBe(true);
  expect(await way(jan)).toEqual({ budget: 'none', jars: true, bills: false });
  expect(await way(ewa)).toEqual({ budget: '503020', jars: false, bills: true });
});
