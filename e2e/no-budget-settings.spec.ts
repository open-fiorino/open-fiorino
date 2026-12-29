import { randomUUID } from 'node:crypto';
import { type Browser, expect, type Page } from '@playwright/test';
import { mbankFile, signUp, sql, startEnvelopes, uploadBank } from './helpers';
import { onDay } from './on-day';

const ROWS: Parameters<typeof mbankFile>[0] = [
  ['2026-12-18', 'BIEDRONKA 1234', '', -412.3],
  ['2026-12-12', 'Kino Przykład', '', -64],
  ['2026-12-08', 'KFC Centrum', '', -96.5],
  ['2026-12-03', 'NETFLIX.COM', '', -60],
  ['2026-12-01', 'Wynagrodzenie', 'Firma Przykład', 7200],
  ['2026-11-20', 'BIEDRONKA 1234', '', -620],
  ['2026-11-01', 'Wynagrodzenie', 'Firma Przykład', 7000],
];
const DAY = '2026-12-22';

/** The story is told on 2026-12-22. */
const test = onDay(DAY);

async function start(page: Page) {
  await signUp(page);
  expect((await uploadBank(page.request, mbankFile(ROWS))).ok()).toBe(true);
  await startEnvelopes(page.request, '2026-12');
}

const json = async (page: Page, url: string) => (await page.request.get(url)).json();
const methods = async (page: Page) => (await json(page, `/api/savings?day=${DAY}`)).methods;

/** Everything a budget keeps: amounts and moves of envelopes, shops given to them, categories. */
const kept = async (page: Page) => ({
  envelopes: await json(page, '/api/envelopes?month=2026-12'),
  shops: await json(page, '/api/envelopes/shops'),
  kinds: await json(page, '/api/envelopes/kinds'),
  categories: await json(page, '/api/bank/categories'),
});

async function pickNone(page: Page) {
  await page.getByRole('radio', { name: /^Bez budżetu/ }).check();
  const window = page.getByRole('dialog', { name: 'Bez budżetu' });
  await expect(window.getByText(/^Z menu znikają Budżet, Koperty/)).toBeVisible();
  await expect(
    window.getByTestId('none-stays').getByRole('checkbox', { name: /^Płatności/ }),
  ).not.toBeChecked();
  return window;
}

test('without a budget nothing is lost: undo and going back to envelopes bring it all back @phone', async ({
  page,
}) => {
  await start(page);
  const [food, out] = (await json(page, '/api/envelopes?month=2026-12')).envelopes as { id: number }[];
  const move = await page.request.post('/api/envelopes/moves', {
    data: { month: '2026-12', from: { envelope: food!.id }, to: { envelope: out!.id }, amount: 25 },
  });
  expect(move.ok(), await move.text()).toBe(true);
  expect(
    (await page.request.put('/api/savings', { data: { jars: true, week52: true, week52Start: DAY } })).ok(),
  ).toBe(true);
  const before = await kept(page);

  await page.goto('/savings');
  let window = await pickNone(page);
  const stays = window.getByTestId('none-stays');
  await expect(stays.getByRole('checkbox', { name: /^Skarbonki celowe/ })).toBeChecked();
  await expect(stays.getByRole('checkbox', { name: /^Wyzwanie 52 tygodni/ })).toBeChecked();
  await expect(stays.getByRole('checkbox', { name: /^Najpierw odłóż/ })).toHaveCount(0);
  await expect(window.getByText(/^Podgląd na Waszym miesiącu/)).toHaveCount(0);
  await stays.getByRole('checkbox', { name: /^Wyzwanie 52 tygodni/ }).uncheck();
  await stays.getByRole('checkbox', { name: /^Płatności/ }).check();
  await window.getByRole('button', { name: 'Tak, włącz Bez budżetu' }).click();
  await expect(page.getByText('Budżet wyłączony.', { exact: false })).toBeVisible();
  await expect(page.getByRole('radio', { name: /^Bez budżetu/ })).toBeChecked();
  expect(await methods(page)).toMatchObject({ budget: 'none', bills: true, jars: true, week52: false });

  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(page.getByText('Przywrócono poprzednie ustawienia.')).toBeVisible();
  await expect(page.getByRole('radio', { name: /^Koperty/ })).toBeChecked();
  expect(await methods(page)).toMatchObject({ budget: 'envelopes', bills: false, jars: true, week52: true });
  expect(await kept(page)).toEqual(before);

  window = await pickNone(page);
  await window.getByRole('button', { name: 'Tak, włącz Bez budżetu' }).click();
  await expect(page.getByText('Budżet wyłączony.', { exact: false })).toBeVisible();
  await expect(page.getByRole('radio', { name: /^Bez budżetu/ })).toBeChecked();
  expect(await methods(page)).toMatchObject({ budget: 'none', bills: false, jars: true, week52: true });

  await page.getByRole('radio', { name: /^Koperty/ }).check();
  window = page.getByRole('dialog', { name: 'Koperty' });
  await expect(window.getByText(/zastąpi metodę „Bez budżetu”/)).toBeVisible();
  await window.getByRole('button', { name: 'Tak, włącz Koperty' }).click();
  await expect(page.getByTestId('envelope-settings')).toBeVisible();
  expect(await methods(page)).toMatchObject({ budget: 'envelopes', jars: true, week52: true });
  expect(await kept(page)).toEqual(before);
});

test('the settings show the cards and reminders of each way of the budget', async ({ page }) => {
  await start(page);
  await page.goto('/savings');
  const addOns = page.getByTestId('add-ons');
  const reminders = page.getByTestId('saving-reminders');
  const shows = async (envelopes: boolean, categories: boolean, payment: boolean, bills: boolean) => {
    await expect(page.getByTestId('envelope-settings')).toHaveCount(envelopes ? 1 : 0);
    await expect(page.getByTestId('category-kinds')).toHaveCount(categories ? 1 : 0);
    await expect(reminders.getByRole('checkbox', { name: 'w kopercie wydane za dużo' })).toHaveCount(
      envelopes || categories ? 1 : 0,
    );
    await expect(reminders.getByRole('checkbox', { name: 'zbliża się stała płatność' })).toHaveCount(
      payment ? 1 : 0,
    );
    await expect(reminders.getByRole('checkbox', { name: 'wyciąg z konta jest stary' })).toHaveCount(1);
    await expect(addOns.getByRole('checkbox', { name: /^Płatności/ })).toHaveCount(bills ? 1 : 0);
  };

  await shows(true, false, true, false);

  await page.getByRole('radio', { name: /^50\/30\/20/ }).check();
  await page
    .getByRole('dialog', { name: '50/30/20' })
    .getByRole('button', { name: 'Tak, włącz 50/30/20' })
    .click();
  await expect(page.getByRole('radio', { name: /^50\/30\/20/ })).toBeChecked();
  await shows(false, true, true, false);

  const window = await pickNone(page);
  await window.getByRole('button', { name: 'Tak, włącz Bez budżetu' }).click();
  await expect(page.getByRole('radio', { name: /^Bez budżetu/ })).toBeChecked();
  await shows(false, false, false, true);

  // Payments without a budget: ticking shows the add-on first, unticking is at once.
  await addOns.getByRole('checkbox', { name: /^Płatności/ }).check();
  const bills = page.getByRole('dialog', { name: 'Płatności' });
  await bills.getByRole('button', { name: 'Włącz dodatek' }).click();
  await expect(page.getByText('Włączono dodatek „Płatności”.')).toBeVisible();
  await expect(reminders.getByRole('checkbox', { name: 'zbliża się stała płatność' })).toHaveCount(1);
  expect((await methods(page)).bills).toBe(true);

  await addOns.getByRole('checkbox', { name: /^Płatności/ }).uncheck();
  await expect(page.getByText('Wyłączono „Płatności”.')).toBeVisible();
  await expect(reminders.getByRole('checkbox', { name: 'zbliża się stała płatność' })).toHaveCount(0);
  expect((await methods(page)).bills).toBe(false);
});

async function child(browser: Browser, owner: Page): Promise<{ page: Page; id: number }> {
  const invite = await owner.request.post('/api/household/invites', {
    data: { email: `${randomUUID()}@example.com`, role: 'child' },
  });
  expect(invite.status()).toBe(201);
  const page = await browser.newPage();
  const r = await page.request.post('/api/auth/join', {
    data: { token: (await invite.json()).token, name: 'Jaś', password: 'correct-horse' },
  });
  expect(r.status()).toBe(201);
  return { page, id: (await r.json()).id };
}

test('the preview of a child lists no envelopes without a budget', async ({ browser, page }) => {
  await start(page);
  const kid = await child(browser, page);
  const [first] = (await json(page, '/api/envelopes?month=2026-12')).envelopes as {
    id: number;
    name: string;
  }[];
  await sql('UPDATE envelopes SET user_id = $1 WHERE id = $2', [kid.id, first!.id]);
  const preview = () => json(page, `/api/household/members/${kid.id}/preview`);
  expect((await preview()).envelopes).toEqual([first!.name]);

  expect((await page.request.put('/api/savings', { data: { budget: 'none' } })).ok()).toBe(true);
  expect((await preview()).envelopes).toEqual([]);
  await page.goto(`/household?preview=${kid.id}`);
  const card = page.locator('ui-card', { has: page.getByRole('heading', { name: 'Tak widzi Jaś' }) });
  await expect(card.getByRole('heading', { name: 'Skarbonki' })).toBeVisible();
  await expect(card.getByRole('heading', { name: 'Koperty i skarbonki' })).toHaveCount(0);
  await expect(card.getByText(first!.name, { exact: true })).toHaveCount(0);

  expect((await page.request.put('/api/savings', { data: { budget: 'envelopes' } })).ok()).toBe(true);
  expect((await preview()).envelopes).toEqual([first!.name]);
  await kid.page.close();
});
