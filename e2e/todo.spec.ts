import { type APIRequestContext, expect, type Locator, type Page } from '@playwright/test';
import { joinHousehold, mbankFile, signUp, uploadBank } from './helpers';
import { onDay } from './on-day';

const DAY = '2026-12-20';

/** The story is told on 2026-12-20. */
const test = onDay(DAY);
const at = (page: Page) => page.clock.setFixedTime(new Date(`${DAY}T10:00:00`));
const said = (page: Page) => page.locator('body > [data-announcer]');
/** The news of the crest so far are heard, so they take no row. */
const heard = async (r: APIRequestContext) => {
  await r.get('/api/badges/news');
  await r.post('/api/badges/seen');
};
const transactions = async (r: APIRequestContext) =>
  (await (await r.get('/api/bank/transactions')).json()).total;
const bill = (r: APIRequestContext, name: string, anchor: string, amount: number) =>
  r.post('/api/bills', { data: { name, amount, cycle: 'monthly', anchor, accountId: null } });

async function open(page: Page) {
  await at(page);
  await page.goto('/dashboard');
  const todo = page.getByTestId('todo');
  await expect(todo).toBeVisible();
  return todo;
}

/**
 * Ends a row with its one button: a tick in place of its drawing, the row folds, "Cofnij" takes the focus and a
 * screen reader hears it; "Cofnij" brings the row back with the focus on it. Ended again, it stays so after a reload.
 */
async function endAndUndo(page: Page, todo: Locator, name: string, action: string, words: string) {
  const row = todo.locator('li').filter({ hasText: name });
  const before = await transactions(page.request);
  await expect(row.locator('a, button')).toHaveCount(1);
  await row.getByRole('button', { name: `${action}: ${name}` }).click();
  await expect(row.getByTestId('tick')).toBeVisible();
  await expect(row).toHaveCount(0);
  const undo = todo.getByRole('button', { name: `Cofnij: ${name}` });
  await expect(undo).toBeFocused();
  await expect(todo).toContainText(words);
  await expect(said(page)).toHaveAttribute('data-announcer', new RegExp(`^${words}`));
  expect(await transactions(page.request)).toBe(before);

  await page.keyboard.press('Enter');
  await expect(row).toHaveCount(1);
  await expect(row).toBeFocused();
  await expect(said(page)).toHaveAttribute('data-announcer', new RegExp(`^Przywrócone: ${name}`));
  await expect(undo).toHaveCount(0);

  await row.getByRole('button', { name: `${action}: ${name}` }).click();
  await expect(undo).toBeFocused();
  await page.reload();
  await page.getByRole('heading', { level: 1 }).waitFor();
  await page.waitForLoadState('networkidle');
  await expect(row).toHaveCount(0);
  await expect(undo).toHaveCount(0);
}

test('"Zapłacone" on a payment ticks it, folds the row, adds no transaction and "Cofnij" brings it back @phone', async ({
  page,
}) => {
  await signUp(page);
  await heard(page.request);
  await bill(page.request, 'Prąd', '2026-12-22', 1186.4);
  const todo = await open(page);
  const row = todo.locator('li').filter({ hasText: 'Prąd' });
  await expect(row.locator('app-todo-mark')).toHaveAttribute('data-icon', 'payments');
  await expect(row).toHaveAttribute('data-pillar', 'saving');
  const line = row.locator('.meta');
  await expect(line).toHaveText(/^1\s186,40\szł, za\s2\sdni$/);
  expect(await line.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
  await row.getByRole('button', { name: 'Zapłacone: Prąd' }).click();
  const tick = row.getByTestId('tick');
  await expect(tick).toBeVisible();
  expect(await tick.boundingBox()).toEqual(await row.locator('app-todo-mark').boundingBox());
  await todo.getByRole('button', { name: 'Cofnij: Prąd' }).click();
  await expect(row.getByRole('button', { name: 'Zapłacone: Prąd' })).toBeVisible();
  await expect(todo.locator('.x, [aria-expanded]')).toHaveCount(0);
  await endAndUndo(page, todo, 'Prąd', 'Zapłacone', 'Zapłacone: Prąd');
});

test('an installment, an own reminder and a step of saving end and come back the same way', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  await heard(r);
  await r.post('/api/loans', {
    data: {
      name: 'Mieszkanie',
      amount: 300_000,
      firstDue: '2026-01-21',
      months: 300,
      rate: 6,
      kind: 'equal',
    },
  });
  await r.post('/api/reminders', { data: { title: 'Oddać książki', day: DAY } });
  await uploadBank(r, mbankFile([['2026-12-01', 'Zakupy przykładowe', '', -50]]));
  await r.put('/api/savings', { data: { week52: true, week52Start: DAY, week52Down: false } });
  const todo = await open(page);
  await todo.getByRole('button', { name: /^Jeszcze/ }).click();

  const installment = todo.locator('li').filter({ hasText: 'Rata: Mieszkanie' });
  await expect(installment).toHaveAttribute('data-pillar', 'debts');
  await expect(installment.locator('.meta')).toHaveText(/zł, jutro$/);
  await endAndUndo(page, todo, 'Rata: Mieszkanie', 'Zapłacone', 'Zapłacone: Rata: Mieszkanie');

  await expect(todo.locator('li').filter({ hasText: 'Oddać książki' }).locator('.meta')).toHaveText(
    /^20\sgru, dziś$/,
  );
  await endAndUndo(page, todo, 'Oddać książki', 'Zrobione', 'Zrobione: Oddać książki');

  await todo.getByRole('button', { name: /^Jeszcze/ }).click();
  await endAndUndo(page, todo, 'Odłóż 10', 'Odłożone', 'Odłożone: Odłóż 10');
  const { methods } = await (await r.get('/api/savings')).json();
  expect(methods.week52Done).toEqual([1]);
});

test('"Więcej" of one envelope opens it, of IKE the limits; several envelopes over stay one row', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  await heard(r);
  await uploadBank(
    r,
    mbankFile([
      ['2026-12-01', 'BIEDRONKA 12', '', -900],
      ['2026-12-01', 'ORLEN 7', '', -290],
    ]),
  );
  const make = async (name: string, amount: number) =>
    (await (await r.post('/api/envelopes', { data: { month: '2026-12', name, amount } })).json())
      .id as number;
  const food = await make('Jedzenie', 850);
  await r.post('/api/investments/operations', {
    data: {
      newAccount: { name: 'IKE Ola', broker: 'other', wrapper: 'ike' },
      items: [{ type: 'deposit', date: '2026-03-01', amount: 1000 }],
    },
  });
  const todo = await open(page);
  const over = todo.locator('li').first();
  await expect(over.locator('strong')).toHaveText('Jedzenie');
  await expect(over.locator('.meta.bad')).toHaveText(/^Za dużo o 50\szł$/);
  await expect(over.locator('app-todo-mark')).toHaveAttribute('data-icon', 'envelope');
  await expect(over).toHaveAttribute('data-pillar', 'saving');
  await over.getByRole('link', { name: 'Więcej: Jedzenie' }).click();
  await expect(page).toHaveURL(new RegExp(`/envelopes\\?envelope=${food}$`));
  await expect(page.getByRole('dialog', { name: 'Jedzenie' })).toBeVisible();

  await open(page);
  await todo.getByRole('link', { name: 'Więcej: Ostatnie dni na IKE' }).click();
  await expect(page).toHaveURL(/\/investments\/accounts$/);

  await make('Transport', 200);
  await open(page);
  await expect(todo.locator('li').filter({ hasText: 'Jedzenie' })).toHaveCount(1);
  await expect(over.locator('strong')).toHaveText('Transport, Jedzenie');
  await expect(over.locator('.meta.bad')).toHaveText(/^Za dużo o 140\szł$/);
  await over.getByRole('link', { name: /^Więcej: Transport, Jedzenie/ }).click();
  await expect(page).toHaveURL(/\/envelopes$/);
});

test('the last thing done shows the drawing and the next payment; without payments only the words', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  await heard(r);
  await r.post('/api/reminders', { data: { title: 'Oddać książki', day: DAY } });
  let todo = await open(page);
  await todo.getByRole('button', { name: 'Zrobione: Oddać książki' }).click();
  await expect(todo.getByTestId('all-done')).toContainText('Wszystko zrobione');
  await expect(todo.locator('ui-scene')).toBeVisible();
  await expect(todo.getByTestId('next-payment')).toHaveCount(0);

  await bill(r, 'Czynsz', '2027-01-02', 890);
  await r.post('/api/reminders', { data: { title: 'Kupić bilet', day: DAY } });
  todo = await open(page);
  await todo.getByRole('button', { name: 'Zrobione: Kupić bilet' }).click();
  const next = todo.getByTestId('next-payment');
  await expect(next).toContainText('Następny: Czynsz');
  await expect(next).toContainText(/890,00\szł, 2 stycznia/);
  await expect(next.locator('app-todo-mark')).toHaveAttribute('data-icon', 'payments');
  await expect(next).toHaveAttribute('data-pillar', 'saving');
});

test('an envelope over, a payment, an installment, IKE, a statement and an own reminder have icons of one size', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  await heard(r);
  await uploadBank(r, mbankFile([['2026-12-01', 'BIEDRONKA 12', '', -900]]));
  await uploadBank(
    r,
    mbankFile([['2026-11-05', 'Zakupy przykładowe', '', -20]], '22 1140 2004 0000 3002 0000 0002'),
  );
  await r.post('/api/envelopes', { data: { month: '2026-12', name: 'Jedzenie', amount: 850 } });
  await bill(r, 'Prąd', '2026-12-22', 186.4);
  await r.post('/api/loans', {
    data: {
      name: 'Mieszkanie',
      amount: 300_000,
      firstDue: '2026-01-21',
      months: 300,
      rate: 6,
      kind: 'equal',
    },
  });
  await r.post('/api/investments/operations', {
    data: {
      newAccount: { name: 'IKE Ola', broker: 'other', wrapper: 'ike' },
      items: [{ type: 'deposit', date: '2026-03-01', amount: 1000 }],
    },
  });
  await r.post('/api/reminders', { data: { title: 'Oddać książki', day: DAY } });
  const todo = await open(page);
  await todo.getByRole('button', { name: /^Jeszcze/ }).click();
  const rows: [string, string, string][] = [
    ['Jedzenie', 'envelope', 'saving'],
    ['Prąd', 'payments', 'saving'],
    ['Rata: Mieszkanie', 'loans', 'debts'],
    ['Ostatnie dni na IKE', 'limits', 'investing'],
    ['Wyciąg', 'file', 'saving'],
    ['Oddać książki', 'bell', ''],
  ];
  const starts = new Set<number>();
  for (const [name, icon, pillar] of rows) {
    const row = todo.locator('li').filter({ hasText: name });
    await expect(row).toHaveAttribute('data-pillar', pillar);
    const mark = row.locator('app-todo-mark');
    await expect(mark).toHaveAttribute('data-icon', icon);
    expect((await mark.boundingBox())!.width).toBe(32);
    const svg = (await mark.locator('svg').boundingBox())!;
    expect([svg.width, svg.height]).toEqual([28, 28]);
    starts.add(Math.round((await row.locator('.text').boundingBox())!.x));
  }
  expect([...starts]).toHaveLength(1);
  await expect(todo.locator('li').filter({ hasText: 'Ostatnie dni na IKE' }).locator('.meta')).toHaveText(
    /^31\sgru, za\s11\sdni$/,
  );
  await expect(todo.locator('ui-envelope, ui-picture')).toHaveCount(0);
});

test('a person who only looks may end their own reminders, but not tick a step of saving', async ({
  page,
  browser,
}) => {
  await signUp(page);
  await uploadBank(page.request, mbankFile([['2026-12-01', 'Zakupy przykładowe', '', -50]]));
  await page.request.put('/api/savings', { data: { week52: true, week52Start: DAY, week52Down: false } });
  const { householdId } = await (await page.request.get('/api/auth/me')).json();
  const viewer = await browser.newPage();
  await signUp(viewer);
  await joinHousehold(viewer, householdId, 'viewer');
  await heard(viewer.request);
  await viewer.request.post('/api/reminders', { data: { title: 'Moje', day: DAY } });
  const todo = await open(viewer);
  const step = todo.locator('li').filter({ hasText: 'wyzwanie 52 tygodni' });
  await expect(step).toBeVisible();
  await expect(step.locator('a, button')).toHaveCount(0);
  await todo.getByRole('button', { name: 'Zrobione: Moje' }).click();
  await expect(todo.getByRole('button', { name: 'Cofnij: Moje' })).toBeFocused();
  expect((await viewer.request.post('/api/savings/week52', { data: { week: 1, done: true } })).status()).toBe(
    403,
  );
  await viewer.close();
});

test('with less motion nothing moves: no tick drawn, no fold, a still drawing', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await signUp(page);
  await heard(page.request);
  await page.request.post('/api/reminders', { data: { title: 'Oddać książki', day: DAY } });
  const todo = await open(page);
  await todo.getByRole('button', { name: 'Zrobione: Oddać książki' }).click();
  await expect(todo.getByTestId('all-done')).toBeVisible();
  await expect(todo.getByRole('button', { name: 'Cofnij: Oddać książki' })).toBeFocused();
  expect(await todo.evaluate((card) => card.getAnimations({ subtree: true }).length)).toBe(0);
});
