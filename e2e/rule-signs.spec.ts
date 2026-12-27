import { type APIRequestContext, type Browser, expect, type Page, test } from '@playwright/test';
import { addDays } from '../apps/api/src/common/dates';
import { headerAction, joinHousehold, noSidewaysScroll, signUp, sql, upload, xtbFile } from './helpers';
import { reliefAccount } from './relief.helpers';

const today = new Date().toISOString().slice(0, 10);
const MONTHS = ['sty', 'lut', 'mar', 'kwi', 'maj', 'cze', 'lip', 'sie', 'wrz', 'paź', 'lis', 'gru'];
const shortDay = (d: string) => `${Number(d.slice(8))} ${MONTHS[Number(d.slice(5, 7)) - 1]} ${d.slice(0, 4)}`;
const XTB = xtbFile([
  ['Deposit', null, '2020-01-02T08:00:00', 5000, 'Blik'],
  ['Stock purchase', 'AAA.PL', '2020-01-02T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
]);

const synced = (r: APIRequestContext) =>
  expect.poll(async () => (await (await r.get('/api/investments/portfolio')).json()).syncing).toBe(false);
/** The yearly limits of retirement accounts stand on the screen of accounts once taxes are on. */
const withTaxes = (r: APIRequestContext) => r.patch('/api/layout/features', { data: { tax: true } });
const ike = (r: APIRequestContext, date = addDays(today, -10)) =>
  reliefAccount(r, 'ike', [{ type: 'deposit', date, amount: 2000 }], 'IKE Ola');
const sign = (page: Page, id: string) => page.getByTestId(`sign-${id}`);
/** Clicks and waits until the server has stored the change, so a reload or another browser sees it. */
const stored = async (page: Page, target: { click: () => Promise<void> }) => {
  const done = page.waitForResponse((r) => r.url().includes('/api/') && r.request().method() !== 'GET');
  await target.click();
  expect((await done).ok()).toBe(true);
};
const me = async (page: Page) =>
  (await (await page.request.get('/api/auth/me')).json()) as { id: number; householdId: number };
/** The news so far are heard, so the next ones come one by one. */
const heard = async (r: APIRequestContext) => {
  await r.get('/api/badges/news');
  await r.post('/api/badges/seen');
};

test('a payment to an IKE shows its sign in the card of the IKE; "x" hides it for good, the crest still counts it @phone', async ({
  page,
  browser,
}) => {
  const { email } = await signUp(page);
  await withTaxes(page.request);
  await ike(page.request);
  await page.goto('/investments/accounts');
  const card = page.getByTestId(`ike-${(await me(page)).id}`);
  const future = card.getByTestId('sign-futureAccount');
  await expect(future).toContainText('Konto na przyszłość');
  await expect(future).toContainText(
    new RegExp(`Dobra zasada, spełniona ${shortDay(addDays(today, -10)).replace(/ /g, '\\s')}`),
  );
  await noSidewaysScroll(page);
  const x = future.getByRole('button', { name: 'Ukryj: Konto na przyszłość' });
  await expect(x).toHaveCSS('width', '44px');
  await stored(page, x);
  await expect(card).toContainText('Ukryte. Zostaje w „Mój herb”.');
  await expect(card.getByRole('button', { name: 'Cofnij ukrycie: Konto na przyszłość' })).toBeFocused();

  const other = await (await browser.newContext()).newPage();
  expect(
    (await other.request.post('/api/auth/login', { data: { email, password: 'correct-horse' } })).ok(),
  ).toBe(true);
  await other.goto('/investments/accounts');
  await expect(other.getByTestId(`ike-${(await me(other)).id}`)).toContainText('IKE Ola');
  await other.waitForLoadState('networkidle');
  await expect(sign(other, 'futureAccount')).toBeHidden();
  await other.goto('/crest');
  await expect(other.getByTestId('crest').getByText('1 z 5 zasad').first()).toBeVisible();
  await expect(other.getByRole('button', { name: /^Spełniona Konto na przyszłość/ })).toBeVisible();
  await other.close();
});

test('"Cofnij" and the settings of the crest bring the sign back', async ({ page }) => {
  await signUp(page);
  await withTaxes(page.request);
  await ike(page.request);
  await page.goto('/investments/accounts');
  const future = sign(page, 'futureAccount');
  await future.getByRole('button', { name: 'Ukryj: Konto na przyszłość' }).focus();
  await page.keyboard.press('Enter');
  await stored(page, page.getByRole('button', { name: 'Cofnij ukrycie: Konto na przyszłość' }));
  await expect(future.getByRole('button', { name: 'Ukryj: Konto na przyszłość' })).toBeFocused();
  await page.reload();
  await expect(future).toContainText('Dobra zasada');

  await stored(page, future.getByRole('button', { name: 'Ukryj: Konto na przyszłość' }));
  await page.goto('/crest');
  await (await headerAction(page, 'Ustawienia herbu')).click();
  const settings = page.getByRole('dialog', { name: 'Ustawienia herbu' });
  await settings.getByRole('button', { name: 'Pokaż ukryte znaki' }).click();
  await expect(settings).toContainText('Znaki wróciły na swoje miejsca.');
  await page.goto('/investments/accounts');
  await expect(future).toContainText('Dobra zasada');
});

test('a hidden rule that stops being met comes back and says what is missing', async ({ page }) => {
  await signUp(page);
  await withTaxes(page.request);
  const id = await ike(page.request);
  await page.goto('/investments/accounts');
  await stored(page, sign(page, 'futureAccount').getByRole('button', { name: 'Ukryj: Konto na przyszłość' }));
  await expect(page.getByText('Ukryte. Zostaje w „Mój herb”.')).toBeVisible();

  // The payment was in fact more than a year ago.
  expect((await page.request.delete(`/api/investments/accounts/${id}`)).ok()).toBe(true);
  await ike(page.request, addDays(today, -400));
  await page.goto('/investments/accounts');
  const future = sign(page, 'futureAccount');
  await expect(future).toContainText('Ostatnia wpłata');
  await expect(future.getByRole('button')).toHaveCount(0);
  await expect(future.locator('.pale')).toHaveCount(1);
  // The crest keeps it.
  const crest = await (await page.request.get('/api/badges')).json();
  expect(crest.rules.find((r: { id: string }) => r.id === 'futureAccount').met).not.toBeNull();
});

async function adult(browser: Browser) {
  const page = await (await browser.newContext()).newPage();
  await signUp(page);
  return page;
}

test('another person of the home still sees their sign after one hid theirs', async ({ browser }) => {
  const [ola, jan] = [await adult(browser), await adult(browser)];
  await joinHousehold(jan, (await me(ola)).householdId, 'owner');
  await withTaxes(ola.request);
  await withTaxes(jan.request);
  await ike(ola.request);
  await reliefAccount(
    jan.request,
    'ike',
    [{ type: 'deposit', date: addDays(today, -5), amount: 1000 }],
    'IKE Jan',
  );
  await ola.goto('/investments/accounts');
  await stored(ola, sign(ola, 'futureAccount').getByRole('button', { name: 'Ukryj: Konto na przyszłość' }));
  await expect(ola.getByText('Ukryte. Zostaje w „Mój herb”.')).toBeVisible();

  await jan.goto('/investments/accounts');
  await expect(jan.getByTestId(`ike-${(await me(jan)).id}`).getByTestId('sign-futureAccount')).toContainText(
    'Dobra zasada',
  );
  // One sign stands in the own card only, never in the card of another person.
  await expect(jan.getByTestId('sign-futureAccount')).toHaveCount(1);
  await ola.close();
  await jan.close();
});

test('a person who signs in after another on the same tab never sees the signs of the one before', async ({
  page,
  browser,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await signUp(page);
  await withTaxes(page.request);
  await ike(page.request);
  await page.goto('/investments/accounts');
  await expect(sign(page, 'futureAccount')).toContainText('Dobra zasada, spełniona');

  const jan = await browser.newContext();
  const { email } = await signUp(await jan.newPage());
  await withTaxes(jan.request);
  await reliefAccount(
    jan.request,
    'ike',
    [{ type: 'deposit', date: addDays(today, -400), amount: 1000 }],
    'IKE Jan',
  );
  await jan.close();

  await page.getByRole('button', { name: /konto i ustawienia$/ }).click();
  await page.locator('app-person-menu [popover]').getByRole('button', { name: 'Wyloguj się' }).click();
  await expect(page).toHaveURL(/sign-in/);
  await page.getByLabel('E-mail').fill(email);
  await page.getByLabel('Hasło', { exact: true }).fill('correct-horse');
  // Without an answer of the server only what is left in the tab could show.
  await page.route('**/api/badges/signs**', (r) => r.abort());
  await page.getByRole('button', { name: 'Zaloguj się', exact: true }).click();
  await expect(page).not.toHaveURL(/sign-in/);
  await page
    .getByRole('navigation', { name: 'Główna nawigacja' })
    .locator('.head')
    .filter({ hasText: 'Inwestowanie' })
    .click();
  await page
    .getByRole('navigation', { name: 'Główna nawigacja' })
    .getByRole('link', { name: /^Konta i limity/ })
    .click();
  await expect(page.getByTestId(`ike-${(await me(page)).id}`)).toContainText('IKE Jan');
  await expect(sign(page, 'futureAccount')).toBeHidden();
  await expect(page.getByText('Dobra zasada, spełniona')).toHaveCount(0);
});

test('each place shows its sign or streak, and a rule not met has no "x"', async ({ page }) => {
  await signUp(page);
  const r = page.request;
  await withTaxes(r);
  await upload(r, XTB);
  await ike(r);
  await synced(r);
  const loan = await r.post('/api/loans', {
    data: { name: 'Dom', amount: 100_000, firstDue: '2024-01-15', months: 120, rate: 5, kind: 'equal' },
  });
  expect(loan.ok()).toBe(true);
  const { id, householdId } = await me(page);
  await r.get('/api/badges/signs');
  // Installments paid on time over three months; reading loans with payments has tests of its own.
  await sql(
    `INSERT INTO badge_months (household_id, user_id, streak, month, members)
     SELECT $1, NULL, 'bridge', m::date, ARRAY[$2::bigint] FROM unnest($3::text[]) m`,
    [householdId, id, ['2026-01-01', '2026-02-01', '2026-03-01']],
  );

  await page.goto('/transactions/accounts');
  await expect(sign(page, 'city')).toContainText('Miasto');
  await expect(sign(page, 'safetyCushion')).toBeHidden();

  await page.goto('/investments');
  await expect(sign(page, 'orchard')).toContainText('Sad');
  await expect(sign(page, 'orchard').getByRole('button', { name: 'Ukryj: Sad' })).toBeVisible();
  await expect(sign(page, 'regularity')).toContainText('Zakupy w 0 z 4 kwartałów');
  await expect(sign(page, 'regularity').getByRole('button')).toHaveCount(0);

  await page.goto('/investments/accounts');
  await expect(sign(page, 'futureAccount')).toContainText('Dobra zasada');

  await page.goto('/investments/assets?view=mix');
  await expect(sign(page, 'spreadRisk')).toContainText('Na razie 1 rodzaj aktywów');
  await expect(sign(page, 'spreadRisk').getByRole('button')).toHaveCount(0);

  await page.goto('/investments/assets');
  await expect(sign(page, 'patience')).toContainText('Dobra zasada, spełniona 2 sty 2023');

  await page.goto('/loans');
  await expect(sign(page, 'bridge')).toContainText('Most');
  await stored(page, sign(page, 'bridge').getByRole('button', { name: 'Ukryj: Most' }));
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Dom' })).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(sign(page, 'bridge')).toBeHidden();
});

test('things to do show a row for a new rule, for a new moment and one for several; "x" and "Zobacz" end it @phone', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  await heard(r);
  await ike(r);
  await page.goto('/dashboard');
  const news = page.getByTestId('todo-news');
  await expect(news).toContainText('Spełniona zasada: Konto na przyszłość');
  await noSidewaysScroll(page);
  await news.getByRole('link', { name: 'Zobacz' }).click();
  await expect(page).toHaveURL(/\/crest$/);
  await expect(page.getByRole('button', { name: /^Spełniona Konto na przyszłość/ })).toHaveAttribute(
    'aria-expanded',
    'true',
  );
  await page.goto('/dashboard');
  await expect(page.getByTestId('todo')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(news).toHaveCount(0);

  // A moment: the home has its first 10 000 zł.
  await sql(
    `INSERT INTO badge_awards (household_id, user_id, badge, level, earned_on, members)
     SELECT household_id, NULL, 'tenThousand', 1, current_date, ARRAY[id] FROM users WHERE id = $1`,
    [(await me(page)).id],
  );
  await page.reload();
  await expect(news).toContainText('Ważna chwila: Pierwsze 10 tysięcy');
  await stored(page, news.getByRole('button', { name: /^Zamknij: Ważna chwila/ }));
  await expect(news).toHaveCount(0);
  await page.reload();
  await expect(page.getByTestId('todo')).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(news).toHaveCount(0);

  for (const badge of ['hundredThousand', 'betterTogether'])
    await sql(
      `INSERT INTO badge_awards (household_id, user_id, badge, level, earned_on, members)
       SELECT household_id, NULL, $2, 1, current_date, ARRAY[id] FROM users WHERE id = $1`,
      [(await me(page)).id, badge],
    );
  await page.reload();
  await expect(news).toContainText('Nowe w herbie: 2');
  await expect(page.getByTestId('todo-news')).toHaveCount(1);
});

test('with three urgent things two stay above the new achievement, the rest under "Jeszcze n"', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  await heard(r);
  for (const title of ['Zapłać czynsz', 'Oddaj książkę', 'Kup bilet'])
    await r.post('/api/reminders', { data: { title, day: today } });
  await ike(r);
  await page.goto('/dashboard');
  const todo = page.getByTestId('todo');
  const rows = todo.locator('li');
  await expect(rows.nth(2)).toContainText('Spełniona zasada: Konto na przyszłość');
  await expect(rows).toHaveCount(3);
  for (const i of [0, 1]) await expect(rows.nth(i)).not.toHaveAttribute('data-testid', /todo-/);
  // Sorted by their day and words, the last reminder waits under "Jeszcze n".
  await expect(todo.getByText('Zapłać czynsz')).toHaveCount(0);
  await todo.getByRole('button', { name: /^Jeszcze \d/ }).click();
  await expect(todo.getByText('Zapłać czynsz')).toBeVisible();
});

test('the closest rule stands last, is put off and closed, and adds nothing to the number of the menu', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  await upload(r, XTB);
  await synced(r);
  await heard(r);
  await page.goto('/dashboard');
  const todo = page.getByTestId('todo');
  const closest = page.getByTestId('todo-closest');
  await expect(closest).toContainText('Najbliższa zasada: Rozłożone ryzyko');
  await expect(closest).toContainText('Na razie 1 rodzaj aktywów');
  await expect(todo.locator('li').last()).toHaveAttribute('data-testid', 'todo-closest');
  await expect(closest.getByRole('link', { name: 'Skład' })).toHaveAttribute(
    'href',
    /\/investments\/assets\?view=mix/,
  );
  const due = (await (await r.get(`/api/reminders?day=${today}`)).json()).due;
  expect(due.map((d: { key: string }) => d.key).filter((k: string) => k.startsWith('rule:'))).toEqual([]);
  await expect(page.getByTestId('menu-reminders')).toHaveCount(0);

  await closest.getByRole('button', { name: /^Więcej: Najbliższa zasada/ }).click();
  await stored(page, closest.getByRole('button', { name: /^Odłóż na jutro/ }));
  await expect(closest).toHaveCount(0);
  await page.reload();
  await expect(todo).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(closest).toHaveCount(0);

  // The next day it is back, until closed.
  await sql(`DELETE FROM reminder_marks WHERE key = 'rule:spread-risk'`);
  await page.reload();
  await closest.getByRole('button', { name: /^Więcej: Najbliższa zasada/ }).click();
  await stored(page, closest.getByRole('button', { name: /^Zamknij/ }));
  await expect(closest).toHaveCount(0);
  const closed = await sql(`SELECT closed FROM reminder_marks WHERE key = 'rule:spread-risk'`);
  expect(closed).toEqual([{ closed: true }]);
  await expect(page.getByTestId('menu-reminders')).toHaveCount(0);
});

test('with the crest hidden no sign, streak or row of it stands on any screen', async ({ page }) => {
  await signUp(page);
  const r = page.request;
  await withTaxes(r);
  await upload(r, XTB);
  await ike(r);
  await synced(r);
  await page.goto('/investments/assets');
  await expect(sign(page, 'patience')).toBeVisible();
  expect((await r.patch('/api/badges/prefs', { data: { off: true } })).ok()).toBe(true);
  for (const path of [
    '/dashboard',
    '/transactions/accounts',
    '/investments',
    '/investments/assets',
    '/investments/assets?view=mix',
    '/investments/accounts',
    '/loans',
  ]) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await page.waitForLoadState('networkidle');
    await expect(page.locator('app-sign:not([hidden])'), path).toHaveCount(0);
    await expect(page.locator('[data-testid^="todo-"]'), path).toHaveCount(0);
  }
});
