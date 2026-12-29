import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { shiftMonth } from '../apps/api/src/common/dates';
import { joinHousehold, mbankFile, setLevel, signUp, sql, upload, uploadBank, xtbFile } from './helpers';

const today = new Date().toISOString().slice(0, 10);
const last = shiftMonth(today.slice(0, 7), -1);
const before = shiftMonth(last, -1);
const IN =
  'w styczniu, w lutym, w marcu, w kwietniu, w maju, w czerwcu, w lipcu, w sierpniu, we wrześniu, w październiku, w listopadzie, w grudniu';
const inMonth = (m: string) => IN.split(', ')[Number(m.slice(5, 7)) - 1]!;
const XTB = xtbFile([
  ['Deposit', null, '2020-01-02T08:00:00', 5000, 'Blik'],
  ['Stock purchase', 'AAA.PL', '2020-01-02T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
]);
/** 3000 zł spent the month before last, 2400 zł last month, and a purchase today so the statement is fresh. */
const STATEMENT = mbankFile([
  [today, 'Gazeta', 'Kiosk Ola', -20, 4580],
  [`${last}-15`, 'Zakupy', 'Sklep Pod Lipami', -1200, 4600],
  [`${last}-05`, 'Zakupy', 'Market Zielony', -1200, 5800],
  [`${before}-15`, 'Zakupy', 'Sklep Na Rogu', -1500, 7000],
  [`${before}-05`, 'Zakupy', 'Targ Ola', -1500, 8500],
]);

const synced = (r: APIRequestContext) =>
  expect.poll(async () => (await (await r.get('/api/investments/portfolio')).json()).syncing).toBe(false);
const me = async (page: Page) =>
  (await (await page.request.get('/api/auth/me')).json()) as { id: number; householdId: number };
const strip = (page: Page) => page.getByTestId('good');

/** A home with all three good things: a new moment, 600 zł less spent last month, and a rule close to being met. */
async function home(page: Page) {
  await signUp(page);
  const r = page.request;
  expect((await uploadBank(r, STATEMENT)).ok()).toBe(true);
  expect((await upload(r, XTB)).ok()).toBe(true);
  await synced(r);
  await r.get('/api/badges/news');
  await r.post('/api/badges/seen');
  await sql(
    `INSERT INTO badge_awards (household_id, user_id, badge, level, earned_on, members)
     SELECT household_id, NULL, 'tenThousand', 1, current_date, ARRAY[id] FROM users WHERE id = $1`,
    [(await me(page)).id],
  );
}

/** Clicks and waits until the server has stored the change. */
async function stored(page: Page, click: () => Promise<void>) {
  const done = page.waitForResponse((r) => r.url().includes('/api/') && r.request().method() === 'POST');
  await click();
  expect((await done).ok()).toBe(true);
}

test('"x" goes through news, lower spending and the closest rule; closed ones stay closed @phone', async ({
  page,
}) => {
  await home(page);
  await page.goto('/dashboard');
  const good = strip(page);
  await expect(good).toHaveAttribute('data-kind', 'news');
  await expect(good.locator('app-todo-mark')).toHaveAttribute('data-icon', 'badge');
  await expect(good).toContainText('Pierwsze 10 tysięcy');
  await expect(good).toContainText('Nowe osiągnięcie');
  await stored(page, () => good.getByRole('button', { name: 'Zamknij: Pierwsze 10 tysięcy' }).click());

  await expect(good).toHaveAttribute('data-kind', 'spending');
  await expect(good.locator('app-todo-mark')).toHaveAttribute('data-icon', 'chart');
  const month = inMonth(last).replace(/^./, (c) => c.toUpperCase());
  await expect(good.locator('strong')).toHaveText(new RegExp(`^${month} 600\\szł mniej$`));
  await expect(good).toContainText(`Wydaliście mniej niż ${inMonth(before)}`);
  await expect(good.getByRole('button', { name: /^Zamknij:/ })).toBeFocused();
  await stored(page, () => good.getByRole('button', { name: /^Zamknij:/ }).click());

  await expect(good).toHaveAttribute('data-kind', 'rule');
  await expect(good.locator('app-todo-mark')).toHaveAttribute('data-icon', 'target');
  await expect(good).toContainText('Blisko zasady: Rozłożone ryzyko');
  await expect(good).toContainText('Na razie 1 rodzaj aktywów');
  await expect(page.getByTestId('menu-reminders')).toHaveCount(0);
  await stored(page, () =>
    good.getByRole('button', { name: 'Zamknij: Blisko zasady: Rozłożone ryzyko' }).click(),
  );
  await expect(good).toHaveCount(0);

  await page.reload();
  await expect(page.getByTestId('todo')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(good).toHaveCount(0);
});

test('a tap on the strip opens the crest, the spending of the month or the screen of the rule, also with the keyboard', async ({
  page,
}) => {
  await home(page);
  await page.goto('/dashboard');
  const good = strip(page);
  await expect(good.getByRole('link')).toHaveAttribute('href', /\/crest\?open=tenThousand-1$/);
  await good.getByRole('link').click();
  await expect(page.getByRole('heading', { name: 'Mój herb', level: 1 })).toBeVisible();
  // The crest drops "open" from the address once it has opened the moment.
  await expect(page).toHaveURL(/\/crest$/);
  await expect(page.locator('[aria-controls="how-tenThousand-1"]')).toHaveAttribute('aria-expanded', 'true');

  await page.goto('/dashboard');
  await expect(good).toHaveAttribute('data-kind', 'spending');
  await good.getByRole('link').focus();
  await stored(page, () => page.keyboard.press('Enter'));
  await expect(page).toHaveURL(new RegExp(`/transactions\\?from=${last}-01&to=${last}-\\d\\d&kind=expense$`));
  await expect(page.getByRole('button', { name: 'Szczegóły: Sklep Pod Lipami' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Szczegóły: Sklep Na Rogu' })).toHaveCount(0);

  await page.goto('/dashboard');
  await expect(good).toHaveAttribute('data-kind', 'rule');
  await good.getByRole('link').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/investments\/assets\?view=mix$/);
  // The rule stays until it is met or closed.
  await page.goto('/dashboard');
  await expect(good).toHaveAttribute('data-kind', 'rule');
});

test('no row of things to do is an achievement or a rule', async ({ page }) => {
  await home(page);
  await page.goto('/dashboard');
  const todo = page.getByTestId('todo');
  await expect(strip(page)).toHaveAttribute('data-kind', 'news');
  await expect(todo.locator('li', { hasText: /Pierwsze 10 tysięcy|Rozłożone ryzyko|mniej/ })).toHaveCount(0);
  await expect(todo.locator('li ui-picture')).toHaveCount(0);
});

test('the strip stays when everything is done', async ({ page }) => {
  await signUp(page);
  const r = page.request;
  expect((await upload(r, XTB)).ok()).toBe(true);
  await synced(r);
  await r.get('/api/badges/news');
  await r.post('/api/badges/seen');
  await page.goto('/dashboard');
  await expect(page.getByTestId('all-done')).toBeVisible();
  await expect(strip(page)).toHaveAttribute('data-kind', 'rule');
});

test('with badges hidden only spending shows; with saving off no spending', async ({ page }) => {
  await home(page);
  const r = page.request;
  expect((await r.patch('/api/badges/prefs', { data: { off: true } })).ok()).toBe(true);
  await page.goto('/dashboard');
  const good = strip(page);
  await expect(good).toHaveAttribute('data-kind', 'spending');
  await good.getByRole('button', { name: /^Zamknij:/ }).click();
  await expect(good).toHaveCount(0);
  await sql(`DELETE FROM reminder_marks WHERE user_id = $1`, [(await me(page)).id]);

  expect((await r.patch('/api/badges/prefs', { data: { off: false } })).ok()).toBe(true);
  expect((await r.patch('/api/layout/features', { data: { saving: false } })).ok()).toBe(true);
  expect(await (await r.get(`/api/dashboard/lower?day=${today}`)).json()).toEqual({ lower: null });
  await page.goto('/dashboard');
  await expect(good).toHaveAttribute('data-kind', 'news');
  await good.getByRole('button', { name: /^Zamknij:/ }).click();
  await expect(good).toHaveAttribute('data-kind', 'rule');
  await good.getByRole('button', { name: /^Zamknij:/ }).click();
  await expect(good).toHaveCount(0);
});

test('a child, a person who sees only the balance and another home get no spending of accounts not seen in full', async ({
  page,
  browser,
}) => {
  await home(page);
  const { householdId } = await me(page);
  const [{ id: account }] = await sql<{ id: number }>(
    'SELECT id FROM bank_accounts WHERE household_id = $1',
    [householdId],
  );
  const lower = async (p: Page) =>
    (await (await p.request.get(`/api/dashboard/lower?day=${today}`)).json()).lower;
  expect(await lower(page)).toMatchObject({ month: last, less: 600 });

  const stranger = await browser.newPage();
  await signUp(stranger);
  expect(await lower(stranger)).toBeNull();
  await stranger.close();

  for (const role of ['child', 'viewer'] as const) {
    const other = await browser.newPage();
    await signUp(other);
    const id = await joinHousehold(other, householdId, role);
    await setLevel(id, 'bank', account!, role === 'child' ? 'full' : 'balance');
    await other.request.patch('/api/layout/features', { data: { saving: true } });
    expect(await lower(other), role).toBeNull();
    await other.goto('/dashboard');
    await expect(other.getByTestId('todo')).toBeVisible();
    await other.waitForLoadState('networkidle');
    await expect(other.locator('[data-testid="good"][data-kind="spending"]')).toHaveCount(0);
    await expect(other.getByText(/600\szł mniej/)).toHaveCount(0);
    await other.close();
  }
});
