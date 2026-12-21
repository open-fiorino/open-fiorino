import { expect, type Page, test } from '@playwright/test';
import { mbankFile, noSidewaysScroll, signUp, startEnvelopes, uploadBank } from './helpers';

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

async function start(page: Page) {
  await signUp(page);
  expect((await uploadBank(page.request, mbankFile(ROWS))).ok()).toBe(true);
  await startEnvelopes(page.request, '2026-12');
}

const envelopes = async (page: Page) => (await page.request.get('/api/envelopes?month=2026-12')).json();
const dashboard = async (page: Page) => (await page.request.get(`/api/dashboard?day=${DAY}`)).json();

test('switch to 50/30/20 and back, envelopes come back unchanged @phone', async ({ page }) => {
  await start(page);
  const before = await envelopes(page);
  expect(before.envelopes.length).toBeGreaterThan(0);

  await page.goto('/savings?method=503020');
  await expect(page.getByTestId('preview')).toBeVisible();
  await page.getByTestId('preview').getByRole('button', { name: 'Włącz', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Tak, włącz 50/30/20' }).click();
  await expect(page.locator('[data-method="503020"]')).toContainText('Włączona');
  await noSidewaysScroll(page);

  await page.goto('/savings/50-30-20?month=2026-12');
  await expect(page.getByTestId('sum')).toContainText(/wpływy 7\s200,00\szł/);
  await noSidewaysScroll(page);
  expect((await dashboard(page)).methods.budget).toBe('503020');

  await page.goto('/savings?method=envelopes');
  await page.getByTestId('preview').getByRole('button', { name: 'Włącz', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Tak, włącz Koperty' }).click();
  await expect(page.locator('[data-method=envelopes]')).toContainText('Włączona');

  expect(await envelopes(page)).toEqual(before);
  await page.goto('/envelopes?month=2026-12');
  await expect(page.getByRole('button', { name: /^Jedzenie/ })).toBeVisible();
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
  const quiz = page.getByTestId('quiz');
  await quiz.getByRole('button', { name: 'Zostaje mało albo nic' }).click();
  await quiz.getByRole('button', { name: 'Wstecz' }).click();
  await quiz.getByRole('button', { name: 'Odkładamy regularnie' }).click();
  await quiz.getByRole('button', { name: '5 minut w miesiącu' }).click();
  await expect(quiz.getByText('Pytanie 3 z 3')).toBeVisible();
  await quiz.getByRole('button', { name: 'Odłożyć na konkretny cel' }).click();
  await expect(quiz.getByText('Polecamy: Skarbonki celowe')).toBeVisible();
  await quiz.getByRole('button', { name: 'Pokaż podgląd' }).click();
  await expect(page.getByTestId('preview').getByRole('heading', { name: 'Skarbonki celowe' })).toBeVisible();
  expect((await methodsOf(page)).jars).toBe(false);
  await quiz.getByRole('button', { name: 'Od nowa' }).click();
  await expect(quiz.getByText('Pytanie 1 z 3')).toBeVisible();
});

test('pay yourself first: percent and payday are saved, ticked on the dashboard and switched off @phone', async ({
  page,
}) => {
  await signUp(page);
  const salary = mbankFile([[`${NOW.slice(0, 8)}01`, 'Wynagrodzenie', 'Firma Przykład', 7200]]);
  expect((await uploadBank(page.request, salary)).ok()).toBe(true);
  await page.goto('/savings?method=payFirst');
  const preview = page.getByTestId('preview');
  await preview.getByRole('button', { name: '15%' }).click();
  await expect(preview.getByText(/^\s*1\s080,00\szł/)).toBeVisible();
  await expect(preview.getByText(/^\s*6\s120,00\szł/)).toBeVisible();
  await preview.getByLabel('Dzień wypłaty').fill('1');
  await preview.getByRole('button', { name: 'Włącz dodatek' }).click();
  await expect(page.getByText('Włączono dodatek „Najpierw odłóż”.')).toBeVisible();
  await expect(page.locator('[data-method=payFirst]')).toContainText('Włączony');
  expect(await methodsOf(page)).toMatchObject({ payFirst: true, payFirstPercent: 15, payFirstDay: 1 });

  await preview.getByRole('button', { name: '20%' }).click();
  await preview.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByText('Ustawienia zapisane.')).toBeVisible();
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

  await page.goto('/savings?method=payFirst');
  await preview.getByRole('button', { name: 'Wyłącz dodatek' }).click();
  await expect(page.getByText('Wyłączono „Najpierw odłóż”.')).toBeVisible();
  expect((await methodsOf(page)).payFirst).toBe(false);
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(page.getByText('Przywrócono poprzednie ustawienia.')).toBeVisible();
  expect(await methodsOf(page)).toMatchObject({ payFirst: true, payFirstPercent: 20, payFirstDay: 1 });
});

test('the 52 weeks start on a chosen day from the highest amount, and a week is ticked @phone', async ({
  page,
}) => {
  await signUp(page);
  const statement = mbankFile([[NOW, 'BIEDRONKA 1234', '', -30]]);
  expect((await uploadBank(page.request, statement)).ok()).toBe(true);
  await page.goto('/savings?method=week52');
  const preview = page.getByTestId('preview');
  await expect(preview.getByText(/Tygodnie 1–13: 910\szł/)).toBeVisible();
  await preview.getByLabel('Start wyzwania').fill(NOW);
  await preview.getByRole('button', { name: 'Malejąco' }).click();
  await expect(preview.getByText(/Tygodnie 1–13: 5\s980\szł/)).toBeVisible();
  await preview.getByRole('button', { name: 'Włącz dodatek' }).click();
  await expect(page.getByText('Włączono dodatek „Wyzwanie 52 tygodni”.')).toBeVisible();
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

test('50/30/20 has a legend by its bars and marks only what the home chose', async ({ page }) => {
  await start(page);
  await page.goto('/savings/50-30-20?month=2026-12');
  await expect(page.locator('ui-legend')).toHaveText('PotrzebyZachciankiOdłożone');
  const row = page.getByRole('row', { name: /^Transport/ });
  await expect(row.locator('ui-pill')).toHaveCount(0);
  await row.getByRole('button', { name: 'Zachcianka' }).click();
  await expect(row.locator('ui-pill')).toHaveText('Wasz wybór');
  await expect(page.locator('app-header').getByRole('link', { name: 'Metody oszczędzania' })).toHaveAttribute(
    'href',
    '/savings',
  );
});
