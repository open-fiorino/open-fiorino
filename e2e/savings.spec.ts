import { expect, type Page, test } from '@playwright/test';
import { mbankFile, noSidewaysScroll, signUp, uploadBank } from './helpers';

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
  const proposal = await (await page.request.get('/api/envelopes/proposal?month=2026-12')).json();
  const started = await page.request.post('/api/envelopes/start', {
    data: { month: '2026-12', items: proposal.items },
  });
  expect(started.ok()).toBe(true);
}

const envelopes = async (page: Page) => (await page.request.get('/api/envelopes?month=2026-12')).json();
const dashboard = async (page: Page) => (await page.request.get(`/api/dashboard?day=${DAY}`)).json();

test('switch to 50/30/20 and back, envelopes come back unchanged @phone', async ({ page }) => {
  await start(page);
  const before = await envelopes(page);
  expect(before.envelopes.length).toBeGreaterThan(0);

  await page.goto('/ustawienia/oszczedzanie?metoda=503020');
  await expect(page.getByTestId('preview')).toBeVisible();
  await page.getByTestId('preview').getByRole('button', { name: 'Włącz', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Tak, włącz 50/30/20' }).click();
  await expect(page.getByLabel('Teraz włączone')).toContainText('Budżet: 50/30/20');
  await noSidewaysScroll(page);

  await page.goto('/oszczedzanie/50-30-20?month=2026-12');
  await expect(page.getByTestId('sum')).toContainText(/wpływy 7\s200,00\szł/);
  await noSidewaysScroll(page);
  expect((await dashboard(page)).methods.budget).toBe('503020');

  await page.goto('/ustawienia/oszczedzanie?metoda=envelopes');
  await page.getByTestId('preview').getByRole('button', { name: 'Włącz', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Tak, włącz Koperty' }).click();
  await expect(page.getByLabel('Teraz włączone')).toContainText('Budżet: Koperty');

  expect(await envelopes(page)).toEqual(before);
  await page.goto('/koperty?month=2026-12');
  await expect(page.getByRole('button', { name: /^Jedzenie i zakupy/ })).toBeVisible();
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
  expect(d.budget).toEqual(budget);
  expect(d.methods.jars).toMatchObject({ count: 1, saved: 700, target: 6000 });
  expect(await envelopes(page)).toEqual(month);

  await page.goto(`/pulpit?day=${DAY}`);
  await expect(page.getByTestId('jars')).toContainText(/700,00\szł/);
  await expect(page.getByTestId('budget')).toContainText('Skarbonki (700,00');

  await page.goto('/skarbonki');
  const row = page.getByTestId('jar-Wakacje');
  await expect(row).toContainText(/700,00\szł/);
  await expect(row).toContainText('Dziś powinno być');
  await noSidewaysScroll(page);
});

test('a piggy bank needs a goal, and the due month cannot be in the past', async ({ page }) => {
  await signUp(page);
  const past = await page.request.post('/api/savings/jars', {
    data: { name: 'Rower', target: 2000, monthly: 200, due: '2026-01', day: DAY },
  });
  expect(past.status()).toBe(400);
  const noGoal = await page.request.post('/api/savings/jars', {
    data: { name: 'Rower', target: 0, monthly: 200, due: '2027-06', day: DAY },
  });
  expect(noGoal.status()).toBe(400);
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

  await page.goto('/ustawienia/oszczedzanie?metoda=jars');
  await page.getByRole('button', { name: 'Włącz dodatek' }).click();
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(page.getByText('Przywrócono poprzednie ustawienia.')).toBeVisible();

  const methods = (await (await page.request.get('/api/savings')).json()).methods;
  expect(methods.jars).toBe(false);
  expect(methods.week52Done).toEqual([1, 2]);
});
