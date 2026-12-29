import { randomUUID } from 'node:crypto';
import { expect, type Page } from '@playwright/test';
import { mbankFile, noSidewaysScroll, signUp, startEnvelopes, uploadBank } from './helpers';
import { onDay } from './on-day';

const ROWS: Parameters<typeof mbankFile>[0] = [
  ['2026-12-18', 'BIEDRONKA 1234', '', -412.3],
  ['2026-12-14', 'ORLEN STACJA 12', '', -260],
  ['2026-12-12', 'Kino Przykład', '', -64],
  ['2026-12-08', 'KFC Centrum', '', -96.5],
  ['2026-12-03', 'NETFLIX.COM', '', -60],
  ['2026-12-01', 'Wynagrodzenie', 'Firma Przykład', 7200],
  ['2026-11-20', 'BIEDRONKA 1234', '', -620],
  ['2026-11-03', 'NETFLIX.COM', '', -60],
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

const envelopes = async (page: Page) => (await page.request.get('/api/envelopes?month=2026-12')).json();
const dashboard = async (page: Page) => (await page.request.get(`/api/dashboard?day=${DAY}`)).json();

test('changing the way of the budget swaps the card and the menu entry, and can be undone @phone', async ({
  page,
}) => {
  await start(page);
  const before = await envelopes(page);
  expect(before.envelopes.length).toBeGreaterThan(0);
  const nav = page.getByRole('navigation', { name: 'Główna nawigacja' });
  const menu = async (shown: string, gone: string) => {
    // A phone lists them in the sheet of the pillar, checked in phone-menu.spec.ts.
    if (page.viewportSize()!.width < 960) return;
    await expect(nav.getByRole('link', { name: shown })).toBeVisible();
    await expect(nav.getByRole('link', { name: gone })).toHaveCount(0);
  };

  await page.goto('/savings');
  await expect(page.getByTestId('envelope-settings')).toBeVisible();
  await menu('Koperty', '50/30/20');

  // A window shows what the method gives and whom it suits; keeping the present one changes nothing.
  await page.getByRole('radio', { name: /^50\/30\/20/ }).check();
  const window = page.getByRole('dialog', { name: '50/30/20' });
  await expect(window.getByText('Gdy wystarczy prosta zasada bez rozpisywania kategorii.')).toBeVisible();
  await expect(window.getByText(/^Podgląd na Waszym miesiącu/)).toBeVisible();
  await window.getByRole('button', { name: 'Zostaw obecną' }).click();
  await expect(page.getByRole('radio', { name: /^Koperty/ })).toBeChecked();
  expect((await dashboard(page)).methods.budget).toBe('envelopes');

  await page.getByRole('radio', { name: /^50\/30\/20/ }).check();
  await window.getByRole('button', { name: 'Tak, włącz 50/30/20' }).click();
  await expect(page.getByTestId('category-kinds')).toBeVisible();
  await expect(page.getByTestId('envelope-settings')).toHaveCount(0);
  await expect(page.getByRole('radio', { name: /^50\/30\/20/ })).toBeChecked();
  await menu('50/30/20', 'Koperty');
  expect((await dashboard(page)).methods.budget).toBe('503020');
  await noSidewaysScroll(page);

  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(page.getByText('Przywrócono poprzednie ustawienia.')).toBeVisible();
  await expect(page.getByTestId('envelope-settings')).toBeVisible();
  await expect(page.getByRole('radio', { name: /^Koperty/ })).toBeChecked();
  await menu('Koperty', '50/30/20');
  expect(await envelopes(page)).toEqual(before);
});

test('needs, wants and saved add up to the income', async ({ page }) => {
  await start(page);
  for (const month of ['2026-12', '2026-11']) {
    const s = await (await page.request.get(`/api/savings/split?month=${month}&day=${DAY}`)).json();
    expect(s.income).toBeGreaterThan(0);
    expect(Math.round((s.needs + s.wants + s.saved) * 100)).toBe(Math.round(s.income * 100));
    expect(Math.round((s.plan.needs + s.plan.wants + s.plan.saved) * 100)).toBe(Math.round(s.income * 100));
  }

  const categories = await (await page.request.get(`/api/savings/split?month=2026-12&day=${DAY}`)).json();
  const fun = categories.categories.find(
    (c: { spent: number; kind: string }) => c.spent > 0 && c.kind === 'want',
  );
  expect(
    (await page.request.put(`/api/savings/categories/${fun.id}`, { data: { kind: 'need' } })).status(),
  ).toBe(204);
  const after = await (await page.request.get(`/api/savings/split?month=2026-12&day=${DAY}`)).json();
  expect(after.needs).toBeCloseTo(categories.needs + fun.spent, 2);
  expect(Math.round((after.needs + after.wants + after.saved) * 100)).toBe(Math.round(after.income * 100));

  const own = await page.request.put('/api/savings', { data: { needs: 60, wants: 30 } });
  expect(own.ok()).toBe(true);
  const tooMuch = await page.request.put('/api/savings', { data: { needs: 80, wants: 30 } });
  expect(tooMuch.status()).toBe(400);
  const split = await (await page.request.get(`/api/savings/split?month=2026-12&day=${DAY}`)).json();
  expect(split.plan).toEqual({ needs: 4320, wants: 2160, saved: 720 });
  expect(split.months).toHaveLength(6);
});

test('money in piggy banks is not counted again as left to spend', async ({ page }) => {
  await start(page);
  const budget = (await dashboard(page)).budget;
  const month = await envelopes(page);

  expect((await page.request.put('/api/savings', { data: { jars: true } })).ok()).toBe(true);
  const jar = await (
    await page.request.post('/api/savings/jars', {
      data: { name: 'Wakacje', target: 6000, monthly: 500, due: '2027-11', initial: 400, day: DAY },
    })
  ).json();
  const deposit = await page.request.post(`/api/savings/jars/${jar.id}/deposits`, {
    data: { amount: 300, date: DAY },
  });
  expect(deposit.status()).toBe(204);

  const d = await dashboard(page);
  // Only the money to distribute gets smaller: by the monthly amount and the deposit.
  expect(d.budget).toEqual({ ...budget, pool: budget.pool - 800 });
  expect(d.methods.jars).toMatchObject({ count: 1, saved: 1200, target: 6000 });
  expect((await envelopes(page)).totals).toEqual(month.totals);

  const [account] = await (await page.request.get('/api/bank/accounts')).json();
  await page.request.patch(`/api/bank/accounts/${account.id}`, {
    data: { balance: 2000, balanceDate: DAY },
  });
  await page.goto(`/dashboard?day=${DAY}`);
  await expect(page.getByTestId('accounts')).toContainText(/w tym 1\s200\szł w skarbonkach/);

  await page.goto('/savings/jars');
  const row = page.getByTestId('jar-Wakacje');
  await expect(row).toContainText(/1\s200,00\szł/);
  // On time it says nothing; late, one sentence with what to put aside.
  await expect(row.locator('p')).toHaveCount(0);
  await page.request.patch(`/api/savings/jars/${jar.id}`, { data: { due: '2027-03' } });
  await page.reload();
  await expect(row.locator('p')).toHaveCount(1);
  await expect(row).toContainText(/Żeby zdążyć \(marzec 2027\), odkładaj .* co miesiąc/);
  await noSidewaysScroll(page);
});

test('a piggy bank needs no goal, but one of zero or due in the past is refused', async ({ page }) => {
  await signUp(page);
  const past = await page.request.post('/api/savings/jars', {
    data: { name: 'Rower', target: 2000, monthly: 200, due: '2026-01', day: DAY },
  });
  expect(past.status()).toBe(400);
  const zero = await page.request.post('/api/savings/jars', {
    data: { name: 'Rower', target: 0, monthly: 200, day: DAY },
  });
  expect(zero.status()).toBe(400);
  const noGoal = await page.request.post('/api/savings/jars', { data: { name: 'Rower', day: DAY } });
  expect(noGoal.status()).toBe(201);
});

test('undo after a method change keeps the ticked weeks of the 52-week challenge', async ({ page }) => {
  await signUp(page);
  const on = await page.request.put('/api/savings', {
    data: { week52: true, week52Start: '2026-12-07', week52Down: false },
  });
  expect(on.ok()).toBe(true);
  for (const week of [1, 2]) {
    expect((await page.request.post('/api/savings/week52', { data: { week, done: true } })).ok()).toBe(true);
  }

  await page.goto('/savings?method=jars');
  await page.getByRole('button', { name: 'Włącz dodatek' }).click();
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(page.getByText('Przywrócono poprzednie ustawienia.')).toBeVisible();

  const methods = (await (await page.request.get('/api/savings')).json()).methods;
  expect(methods.jars).toBe(false);
  expect(methods.week52Done).toEqual([1, 2]);
});

/** This month in the real calendar, for screens that count to today. */
const NOW = new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Warsaw' });
const methodsOf = async (page: Page) => (await (await page.request.get('/api/savings')).json()).methods;

test('three questions end with a method and its preview', async ({ page }) => {
  await signUp(page);
  await page.goto('/savings');
  await page.getByRole('button', { name: 'Pomóż mi wybrać' }).click();
  const quiz = page.getByTestId('quiz');
  await quiz.getByRole('button', { name: 'Zostaje mało albo nic' }).click();
  await quiz.getByRole('button', { name: 'Wstecz' }).click();
  await quiz.getByRole('button', { name: 'Odkładamy regularnie' }).click();
  await quiz.getByRole('button', { name: '5 minut w miesiącu' }).click();
  await expect(quiz.getByText('Pytanie 3 z 3')).toBeVisible();
  await quiz.getByRole('button', { name: 'Odłożyć na konkretny cel' }).click();
  await expect(quiz.getByText('Polecamy: Skarbonki celowe')).toBeVisible();
  await quiz.getByRole('button', { name: 'Od nowa' }).click();
  await expect(quiz.getByText('Pytanie 1 z 3')).toBeVisible();
  for (const answer of ['Odkładamy regularnie', '5 minut w miesiącu', 'Odłożyć na konkretny cel'])
    await quiz.getByRole('button', { name: answer }).click();
  await quiz.getByRole('button', { name: 'Pokaż podgląd' }).click();
  await expect(page.getByRole('dialog', { name: 'Skarbonki celowe' }).getByTestId('preview')).toBeVisible();
  await expect(page).toHaveURL(/\/savings\?method=jars$/);
  expect((await methodsOf(page)).jars).toBe(false);
});

test('pay yourself first: percent and payday are saved, ticked on the dashboard and switched off @phone', async ({
  page,
}) => {
  await signUp(page);
  const salary = mbankFile([[`${NOW.slice(0, 8)}01`, 'Wynagrodzenie', 'Firma Przykład', 7200]]);
  expect((await uploadBank(page.request, salary)).ok()).toBe(true);
  await page.goto('/savings');
  await page.getByRole('checkbox', { name: /^Najpierw odłóż/ }).check();
  const preview = page.getByRole('dialog', { name: 'Najpierw odłóż' });
  await expect(preview.getByText('Przy stałych wpływach, oszczędzanie „z automatu”.')).toBeVisible();
  await preview.getByRole('button', { name: '15%' }).click();
  await expect(preview.getByText(/^\s*1\s080,00\szł/)).toBeVisible();
  await expect(preview.getByText(/^\s*6\s120,00\szł/)).toBeVisible();
  await preview.getByLabel('Dzień wypłaty').fill('1');
  await preview.getByRole('button', { name: 'Włącz dodatek' }).click();
  await expect(page.getByText('Włączono dodatek „Najpierw odłóż”.')).toBeVisible();
  const row = page.locator('[data-method=payFirst]');
  await expect(row).toContainText('15% wpływów, 1. dnia miesiąca');
  expect(await methodsOf(page)).toMatchObject({ payFirst: true, payFirstPercent: 15, payFirstDay: 1 });

  await row.getByRole('button', { name: 'Zmień: Najpierw odłóż' }).click();
  await preview.getByRole('button', { name: '20%' }).click();
  await preview.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByText('Ustawienia zapisane.')).toBeVisible();
  await expect(row).toContainText('20% wpływów, 1. dnia miesiąca');
  await noSidewaysScroll(page);

  await page.goto('/');
  const reminders = page
    .getByTestId('todo')
    .getByRole('listitem')
    .filter({ hasText: /20% wpływów/ });
  await expect(reminders).toContainText(/Odłóż 1\s440\szł/);
  await reminders.getByRole('button', { name: 'Odłożone' }).click();
  await expect(reminders).toBeHidden();
  expect((await methodsOf(page)).payFirstDone).toBe(NOW.slice(0, 7));

  await page.goto('/savings');
  await page.getByRole('checkbox', { name: /^Najpierw odłóż/ }).uncheck();
  await expect(page.getByText('Wyłączono „Najpierw odłóż”.')).toBeVisible();
  expect((await methodsOf(page)).payFirst).toBe(false);
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(page.getByText('Przywrócono poprzednie ustawienia.')).toBeVisible();
  expect(await methodsOf(page)).toMatchObject({ payFirst: true, payFirstPercent: 20, payFirstDay: 1 });
  await expect(page.getByRole('checkbox', { name: /^Najpierw odłóż/ })).toBeChecked();
});

test('the 52 weeks start on a chosen day from the highest amount, and a week is ticked @phone', async ({
  page,
}) => {
  await signUp(page);
  const statement = mbankFile([[NOW, 'BIEDRONKA 1234', '', -30]]);
  expect((await uploadBank(page.request, statement)).ok()).toBe(true);
  await page.goto('/savings');
  await page.getByRole('checkbox', { name: /^Wyzwanie 52 tygodni/ }).check();
  const preview = page.getByRole('dialog', { name: 'Wyzwanie 52 tygodni' });
  await expect(preview.getByText(/Tygodnie 1–13: 910\szł/)).toBeVisible();
  await preview.getByLabel('Start wyzwania').fill(NOW);
  await preview.getByRole('button', { name: 'Malejąco' }).click();
  await expect(preview.getByText(/Tygodnie 1–13: 5\s980\szł/)).toBeVisible();
  await preview.getByRole('button', { name: 'Włącz dodatek' }).click();
  await expect(page.getByText('Włączono dodatek „Wyzwanie 52 tygodni”.')).toBeVisible();
  await expect(page.locator('[data-method=week52]')).toContainText(/^.*od największej kwoty/);
  await page.getByRole('button', { name: 'Zmień: Wyzwanie 52 tygodni' }).click();
  await expect(preview.getByText(/Teraz tydzień 1: 520\szł; odłożone 0\szł/)).toBeVisible();
  await noSidewaysScroll(page);

  await page.goto('/');
  const reminders = page
    .getByTestId('todo')
    .getByRole('listitem')
    .filter({ hasText: /52 tygodni, tydzień 1/ });
  await expect(reminders).toContainText(/Odłóż 520\szł/);
  await reminders.getByRole('button', { name: 'Odłożone' }).click();
  await expect(reminders).toBeHidden();
  expect(await methodsOf(page)).toMatchObject({ week52: true, week52Down: true, week52Done: [1] });
});

test('a piggy bank is added, filled, emptied, changed and removed on its screen @phone', async ({ page }) => {
  await signUp(page);
  const jars = async () => (await (await page.request.get(`/api/savings/jars?day=${NOW}`)).json()).items;
  await page.goto('/savings?method=jars');
  await page.getByTestId('preview').getByRole('button', { name: 'Włącz dodatek' }).click();
  await expect(page.getByText('Włączono dodatek „Skarbonki celowe”.')).toBeVisible();

  await page.goto('/savings/jars');
  await page.locator('ui-empty').getByRole('button', { name: 'Dodaj skarbonkę' }).click();
  const form = page.getByRole('dialog', { name: 'Nowa skarbonka' });
  await form.getByLabel('Na co').fill('Rower');
  await form.getByLabel('Cel').fill('2400');
  await form.getByLabel('Termin').fill(`${Number(NOW.slice(0, 4)) + 1}-12`);
  await form.getByLabel('Co miesiąc').fill('200');
  await form.getByLabel('Już odłożone').fill('300');
  await form.getByRole('button', { name: 'Dodaj skarbonkę' }).click();
  await expect(page.getByText('Skarbonka Rower dodana.')).toBeVisible();
  const jar = page.getByTestId('jar-Rower');
  await expect(jar).toContainText(/500,00\szł/);

  const move = page.getByRole('dialog', { name: 'Skarbonka Rower' });
  await jar.getByRole('button', { name: 'Odłóż albo wyjmij' }).click();
  await expect(move.getByLabel('Kwota')).toHaveValue('200');
  await move.getByRole('button', { name: 'Odłóż', exact: true }).click();
  await expect(page.getByText(/Odłożone 200,00\szł do skarbonki Rower\./)).toBeVisible();
  await expect(jar).toContainText(/700,00\szł/);

  await jar.getByRole('button', { name: 'Odłóż albo wyjmij' }).click();
  await move.getByRole('button', { name: 'Wyjmuję' }).click();
  await move.getByLabel('Kwota').fill('9000');
  await move.getByRole('button', { name: 'Wyjmij', exact: true }).click();
  await expect(move.getByLabel('Kwota')).toHaveAccessibleDescription(/Za dużo/);
  await move.getByLabel('Kwota').fill('50.5');
  await move.getByRole('button', { name: 'Wyjmij', exact: true }).click();
  await expect(page.getByText(/Wyjęte 50,50\szł ze skarbonki Rower\./)).toBeVisible();
  expect((await jars())[0].saved).toBe(649.5);

  await jar.getByRole('button', { name: 'Zmień' }).click();
  const edit = page.getByRole('dialog', { name: 'Zmień skarbonkę' });
  await edit.getByLabel('Cel').fill('3000');
  await edit.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByText('Skarbonka zapisana.')).toBeVisible();
  expect((await jars())[0]).toMatchObject({ target: 3000, saved: 649.5 });
  await noSidewaysScroll(page);

  await jar.getByRole('button', { name: 'Zmień' }).click();
  await edit.getByRole('button', { name: 'Usuń skarbonkę' }).click();
  await edit.getByRole('button', { name: 'Usuń na pewno' }).click();
  await expect(page.getByText('Skarbonka Rower usunięta.')).toBeVisible();
  expect(await jars()).toEqual([]);
});

test('a category moved to wants on the settings counts there on the screen of 50/30/20', async ({ page }) => {
  await start(page);
  await page.request.put('/api/savings', { data: { budget: '503020' } });
  const split = async () =>
    await (await page.request.get(`/api/savings/split?month=2026-12&day=${DAY}`)).json();
  const before = await split();

  await page.goto('/savings');
  const transport = page
    .getByTestId('category-kinds')
    .getByRole('listitem')
    .filter({ hasText: /^Transport/ });
  await expect(transport.getByRole('button', { name: 'Potrzeby' })).toHaveAttribute('aria-pressed', 'true');
  await transport.getByRole('button', { name: 'Zachcianki' }).click();
  await expect(page.getByText('Transport: zachcianka.')).toBeVisible();
  expect((await split()).wants).toBeCloseTo(before.wants + 260, 2);

  await page.goto('/savings/50-30-20?month=2026-12');
  await expect(page.locator('ui-legend')).toHaveText('PotrzebyZachciankiOdłożone');
  const row = page.getByRole('row', { name: /^Transport/ });
  await expect(row).toContainText('Zachcianka');
  await expect(row.locator('ui-pill')).toHaveText('Wasz wybór');
  await expect(page.getByRole('row', { name: /^Jedzenie/ }).locator('ui-pill')).toHaveCount(0);
  await expect(row.getByRole('button')).toHaveCount(0);
  await expect(page.locator('app-header .acts').locator('[appMain], [appMore]')).toHaveCount(0);
  await page.getByRole('link', { name: 'Zmień' }).click();
  await expect(page).toHaveURL(/\/savings$/);
});

test('each add-on is switched on its settings, the menu follows, and switching off can be undone', async ({
  page,
}) => {
  await signUp(page);
  const nav = page.getByRole('navigation', { name: 'Główna nawigacja' });
  await page.goto('/savings');
  const jars = page.getByRole('checkbox', { name: /^Skarbonki celowe/ });
  await jars.check();
  const window = page.getByRole('dialog', { name: 'Skarbonki celowe' });
  await expect(window.getByText('Wakacje, prezenty, ubezpieczenie auta, poduszka finansowa.')).toBeVisible();
  await window.getByRole('button', { name: 'Zamknij' }).click();
  await expect(jars).not.toBeChecked();
  expect((await methodsOf(page)).jars).toBe(false);

  await jars.check();
  await window.getByRole('button', { name: 'Włącz dodatek' }).click();
  await expect(page.getByText('Włączono dodatek „Skarbonki celowe”.')).toBeVisible();
  await expect(jars).toBeChecked();
  await expect(nav.getByRole('link', { name: 'Skarbonki' })).toBeVisible();

  await jars.uncheck();
  await expect(page.getByText('Wyłączono „Skarbonki celowe”.')).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Skarbonki' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(nav.getByRole('link', { name: 'Skarbonki' })).toBeVisible();
  await expect(jars).toBeChecked();
  // Settings and "Zmień" show only for an add-on that is on.
  await expect(page.locator('[data-method=week52]').getByRole('button', { name: /^Zmień/ })).toHaveCount(0);
  await expect(page.locator('[data-method=week52]')).toContainText('Co tydzień 10 zł więcej');
  await expect(nav.getByRole('link', { name: 'Ustawienia' })).toHaveAttribute('href', '/savings');
});

test('an envelope is made and changed, and a word removed, all from the settings @phone', async ({
  page,
}) => {
  await start(page);
  const salary = (await (await page.request.get('/api/bank/transactions?q=wynagrodzenie')).json()).items[0];
  await page.request.patch(`/api/bank/transactions/${salary.id}`, {
    data: { categoryId: salary.categoryId, rule: 'premia' },
  });
  await page.goto('/savings');
  const card = page.getByTestId('envelope-settings');
  await card.getByRole('button', { name: 'Nowa koperta' }).click();
  const add = page.getByRole('dialog', { name: 'Nowa koperta' });
  await add.getByLabel('Nazwa').fill('Hobby');
  await add.getByLabel('Kwota na miesiąc').fill('150');
  await add.getByRole('button', { name: 'Dodaj' }).click();
  await expect(card.getByText('Dodane: Hobby.')).toBeVisible();
  const hobby = card.getByRole('button', { name: /^Hobby/ });
  await expect(hobby).toContainText(/150\szł/);

  await hobby.click();
  const window = page.getByRole('dialog', { name: 'Hobby' });
  await window.getByRole('button', { name: 'Zostaje tutaj' }).click();
  await expect(hobby).toContainText('Zostaje w kopercie');
  // Money is moved on Envelopes, not here.
  await expect(window.getByRole('button', { name: /^Przenieś|^Dołóż/ })).toHaveCount(0);
  await window.getByRole('button', { name: 'Zmień' }).click();
  const edit = page.getByRole('dialog', { name: 'Zmień kopertę' });
  await edit.getByLabel('Sklep albo słowo z opisu').fill('modelarnia');
  await edit.getByRole('button', { name: 'Dodaj' }).click();
  await expect(edit.getByText('modelarnia', { exact: true })).toBeVisible();
  await edit.getByLabel('Nazwa').fill('Modele');
  await edit.getByRole('button', { name: 'Zapisz' }).click();
  await expect(card.getByText('Koperta zapisana.')).toBeVisible();
  await expect(card.getByRole('button', { name: /^Modele/ })).toContainText(/Zostaje w kopercie\s*1$/);
  await noSidewaysScroll(page);

  const words = card.getByRole('button', { name: /^Słowa spoza kopert/ });
  await expect(words).toContainText(/1$/);
  await words.click();
  const list = page.getByRole('dialog', { name: 'Słowa spoza kopert' });
  await list.getByRole('button', { name: 'Usuń regułę premia' }).click();
  await expect(list.getByText('Nie ma słów spoza kopert.')).toBeVisible();
  await list.getByRole('button', { name: 'Zamknij' }).click();
  await expect(words).toContainText(/0$/);
  const after = (await envelopes(page)).envelopes.find((e: { name: string }) => e.name === 'Modele');
  expect(after).toMatchObject({ base: 150, keep: true });
});

test('the old addresses of saving methods lead to the settings, also with a chosen method', async ({
  page,
}) => {
  await signUp(page);
  await page.goto('/settings/savings');
  await expect(page).toHaveURL(/\/savings$/);
  await expect(page.getByRole('heading', { name: 'Ustawienia', level: 1 })).toBeVisible();
  for (const [old, name] of [
    ['/savings?method=jars', 'Skarbonki celowe'],
    ['/savings?method=payFirst', 'Najpierw odłóż'],
    ['/settings/savings?method=503020', '50/30/20'],
  ]) {
    await page.goto(old!);
    await expect(page.getByRole('dialog', { name })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Ustawienia', level: 1 })).toBeAttached();
  }
  await page.getByRole('dialog').getByRole('button', { name: 'Zamknij' }).click();
  await expect(page).toHaveURL(/\/savings$/);
  // A method the home uses already offers nothing to switch on.
  await page.goto('/savings?method=envelopes');
  await expect(page.getByRole('dialog', { name: 'Koperty' })).toContainText('Włączona');
  await expect(page.getByRole('dialog').getByRole('button', { name: /^Tak, włącz/ })).toHaveCount(0);
});

for (const role of ['viewer', 'child'] as const)
  test(`a ${role} sees the settings of Saving without controls, and switches own reminders @phone`, async ({
    browser,
    page,
  }) => {
    await start(page);
    await page.request.put('/api/savings', { data: { jars: true } });
    const invite = await (
      await page.request.post('/api/household/invites', {
        data: { email: `${randomUUID()}@example.com`, role },
      })
    ).json();
    const guest = await browser.newPage({ viewport: page.viewportSize() });
    const joined = await guest.request.post('/api/auth/join', {
      data: { token: invite.token, name: 'Kuba', password: 'correct-horse' },
    });
    expect(joined.status()).toBe(201);
    const writes: string[] = [];
    guest.on('request', (r) => {
      if (r.method() !== 'GET' && r.url().includes('/api/') && !r.url().includes('/api/reminders/kinds'))
        writes.push(`${r.method()} ${r.url()}`);
    });

    await guest.goto('/savings');
    await expect(guest.getByTestId('budget-way')).toContainText(/Koperty.*Włączona/);
    await expect(guest.getByTestId('add-ons')).toContainText(/Skarbonki celowe.*Włączony/);
    await expect(guest.getByRole('radio')).toHaveCount(0);
    await expect(guest.getByTestId('add-ons').getByRole('checkbox')).toHaveCount(0);
    await expect(guest.getByRole('button', { name: /^Nowa koperta|^Pomóż mi wybrać|^Zmień/ })).toHaveCount(0);

    const reminder = guest.getByTestId('saving-reminders').getByLabel(/wyciąg z konta jest stary/);
    await reminder.uncheck();
    await expect(guest.getByText('Nie przypomnimy, gdy wyciąg z konta jest stary.')).toBeVisible();
    expect((await (await guest.request.get(`/api/reminders?day=${DAY}`)).json()).off).toEqual(['statement']);
    expect((await (await page.request.get(`/api/reminders?day=${DAY}`)).json()).off).toEqual([]);

    if (role === 'viewer') {
      await guest.getByRole('button', { name: /^Jedzenie/ }).click();
      const window = guest.getByRole('dialog', { name: 'Jedzenie' });
      await expect(window.getByRole('button', { name: 'Co tu trafia samo' })).toBeVisible();
      await expect(window.getByRole('textbox')).toHaveCount(0);
    } else {
      // A child sees only envelopes made for them.
      await expect(guest.getByTestId('envelope-settings').getByRole('listitem')).toHaveCount(0);
    }
    expect(writes).toEqual([]);
    await noSidewaysScroll(guest);
    await guest.close();
  });
