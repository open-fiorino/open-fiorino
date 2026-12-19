import { expect, type Page, test } from '@playwright/test';
import { mbankFile, noSidewaysScroll, signUp, uploadBank } from './helpers';

/** Three months to average and a December to plan. Kino and Paczkomat have no category. */
const ROWS: Parameters<typeof mbankFile>[0] = [
  ['2026-12-18', 'BIEDRONKA 1234', '', -412.3],
  ['2026-12-14', 'ORLEN STACJA 12', '', -260],
  ['2026-12-12', 'Kino Przykład', '', -64],
  ['2026-12-08', 'KFC Centrum', '', -96.5],
  ['2026-12-03', 'NETFLIX.COM', '', -60],
  ['2026-12-02', 'Paczkomat zakupy', '', -149.99],
  ['2026-12-01', 'Wynagrodzenie', 'Firma Przykład', 7200],
  ['2026-11-20', 'BIEDRONKA 1234', '', -620],
  ['2026-11-15', 'ORLEN STACJA 12', '', -240],
  ['2026-11-08', 'KFC Centrum', '', -120],
  ['2026-11-03', 'NETFLIX.COM', '', -60],
  ['2026-10-20', 'LIDL 22', '', -700],
  ['2026-10-15', 'ORLEN STACJA 12', '', -220],
  ['2026-10-03', 'NETFLIX.COM', '', -60],
  ['2026-09-20', 'BIEDRONKA 1234', '', -680],
  ['2026-09-15', 'ORLEN STACJA 12', '', -250],
  ['2026-09-08', 'KFC Centrum', '', -90],
  ['2026-09-03', 'NETFLIX.COM', '', -60],
];

const DECEMBER = 'from=2026-12-01&to=2026-12-31';

async function start(page: Page) {
  await signUp(page);
  expect((await uploadBank(page.request, mbankFile(ROWS))).ok()).toBe(true);
}

const month = async (page: Page, m = '2026-12') =>
  (await page.request.get(`/api/envelopes?month=${m}`)).json();
const expenses = async (page: Page, query = DECEMBER) =>
  (await (await page.request.get(`/api/bank/transactions/totals?${query}`)).json()).expenses;

test('start from the proposal, cover an overspend from another envelope @phone', async ({ page }) => {
  await start(page);
  await page.goto('/envelopes?month=2026-12');

  const proposal = page.getByRole('heading', { name: 'Propozycja kopert' });
  await expect(proposal).toBeVisible();
  await expect(page.getByText(/wrzesień 2026 – listopad 2026/)).toBeVisible();
  await expect(page.getByLabel('Plan: Jedzenie i zakupy')).toHaveValue('670');
  await expect(page.getByLabel('Plan: Transport')).toHaveValue('240');
  await noSidewaysScroll(page);
  await page.getByRole('button', { name: /Utwórz 4\skoperty/ }).click();
  await expect(page.getByText(/Utworzone: 4\skoperty na 1\s040,00\szł/)).toBeVisible();

  const transport = page.getByRole('button', { name: /^Transport/ });
  await expect(transport).toHaveAccessibleName(/−20,00\szł\s*za dużo/);
  await expect(transport).toContainText('za dużo');
  await expect(page.getByText(/2\skoperty ponad plan/)).toBeVisible();
  await expect(page.getByText(/213,99\szł bez koperty/)).toBeVisible();
  await noSidewaysScroll(page);

  await transport.click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByText(/Za dużo o 20,00\szł/)).toBeVisible();
  await expect(dialog.getByLabel('Z koperty').locator('option:checked')).toContainText('Jedzenie i zakupy');
  await expect(dialog.getByLabel('Kwota')).toHaveValue('20');
  await dialog.getByRole('button', { name: 'Dołóż' }).click();
  await expect(page.getByText(/Dołożone 20,00\szł z koperty Jedzenie i zakupy do Transport/)).toBeVisible();
  await expect(page.getByRole('button', { name: /^Transport/ })).toHaveAccessibleName(
    /0,00\szł\s*zostało z 260,00\szł/,
  );
  await expect(page.getByText(/1\skoperta ponad plan/)).toBeVisible();
  expect((await month(page)).totals.plan).toBe(1040);
  await noSidewaysScroll(page);
});

test('spending in envelopes and without one adds up to the month in Transakcje', async ({ page }) => {
  await start(page);
  const proposal = await (await page.request.get('/api/envelopes/proposal?month=2026-12')).json();
  await page.request.post('/api/envelopes/start', { data: { month: '2026-12', items: proposal.items } });

  const m = await month(page);
  const total = await expenses(page);
  expect(total).toBe(1042.79);
  expect(Math.round((m.totals.spent + m.unassigned.amount) * 100)).toBe(Math.round(total * 100));
  expect(m.unassigned).toEqual({ amount: 213.99, count: 2 });
  expect(await expenses(page, `${DECEMBER}&noEnvelope=true`)).toBe(213.99);

  await page.goto('/envelopes?month=2026-12');
  await page.getByRole('link', { name: 'Zobacz transakcje' }).click();
  await expect(page.getByRole('heading', { name: 'Transakcje', level: 1 })).toBeVisible();
  await expect(page.getByLabel('Kategoria', { exact: true })).toHaveValue('envelope-none');
  await expect(page.getByRole('row', { name: /Kino|Paczkomat/ })).toHaveCount(2);
  await expect(page.getByRole('row', { name: /^Razem/ })).toContainText(/−213,99\szł/);
});

test('a moved plan keeps the total and gives only what is left', async ({ page }) => {
  await start(page);
  const proposal = await (await page.request.get('/api/envelopes/proposal?month=2026-12')).json();
  await page.request.post('/api/envelopes/start', { data: { month: '2026-12', items: proposal.items } });
  const before = await month(page);
  const id = (name: string) => before.envelopes.find((e: { name: string }) => e.name === name).id;

  const move = (from: string, to: string, amount: number) =>
    page.request.post('/api/envelopes/move', {
      data: { month: '2026-12', from: id(from), to: id(to), amount },
    });
  expect((await move('Jedzenie i zakupy', 'Restauracje', 100)).ok()).toBe(true);
  const after = await month(page);
  expect(after.totals.plan).toBe(before.totals.plan);

  const tooMuch = await move('Jedzenie i zakupy', 'Restauracje', 200);
  expect(tooMuch.status()).toBe(400);
  expect((await tooMuch.json()).message).toBe('W tej kopercie zostało tylko 157,70 zł.');
  expect((await move('Transport', 'Restauracje', 1)).status()).toBe(400);
  expect((await month(page)).totals.plan).toBe(before.totals.plan);
});

test('a category belongs to one envelope at most', async ({ page }) => {
  await start(page);
  const categories = await (await page.request.get('/api/bank/categories')).json();
  const food = categories.find((c: { name: string }) => c.name === 'Jedzenie i zakupy');
  const add = (name: string) =>
    page.request.post('/api/envelopes', {
      data: { month: '2026-12', name, group: 'daily', plan: 100, categoryIds: [food.id] },
    });
  expect((await add('Jedzenie')).ok()).toBe(true);
  const second = await add('Zakupy');
  expect(second.status()).toBe(400);
  expect((await second.json()).message).toContain('jest już w kopercie „Jedzenie”');

  await page.goto('/envelopes?month=2026-12');
  await page.getByRole('button', { name: 'Nowa koperta' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('checkbox', { name: 'Transport' })).toBeVisible();
  await expect(dialog.getByRole('checkbox', { name: 'Jedzenie i zakupy' })).toHaveCount(0);
  await expect(dialog.getByText('Już w innych kopertach: Jedzenie i zakupy (Jedzenie)')).toBeVisible();
  await dialog.getByLabel('Nazwa').fill('Auto');
  await dialog.getByLabel('Plan').fill('300');
  await dialog.getByRole('checkbox', { name: 'Transport' }).check();
  await dialog.getByRole('button', { name: 'Dodaj kopertę' }).click();
  await expect(page.getByText('Koperta Auto dodana.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Auto/ })).toHaveAccessibleName(
    /40,00\szł\s*zostało z 300,00\szł/,
  );
});

test('the previous plan is copied with one click, months can be browsed', async ({ page }) => {
  await start(page);
  const proposal = await (await page.request.get('/api/envelopes/proposal?month=2026-12')).json();
  await page.request.post('/api/envelopes/start', { data: { month: '2026-12', items: proposal.items } });

  await page.goto('/envelopes?month=2026-12');
  await expect(page.getByText('grudzień 2026', { exact: true })).toBeVisible();
  await page.getByRole('button', { name: 'Następny miesiąc' }).click();
  await expect(page.getByText('styczeń 2027', { exact: true })).toBeVisible();
  await expect(page.getByText('Na styczeń 2027 nie ma jeszcze planu.')).toBeVisible();
  await page.getByRole('button', { name: 'Skopiuj plan z miesiąca grudzień 2026' }).click();
  await expect(page.getByText('Plan skopiowany z miesiąca grudzień 2026.')).toBeVisible();
  await expect(page.getByRole('button', { name: /^Jedzenie i zakupy/ })).toHaveAccessibleName(
    /670,00\szł\s*zostało z 670,00\szł/,
  );
  expect((await month(page, '2027-01')).totals.plan).toBe(1040);

  await page.getByRole('button', { name: 'Poprzedni miesiąc' }).click();
  await page.getByRole('button', { name: 'Poprzedni miesiąc' }).click();
  await expect(page.getByText('listopad 2026', { exact: true })).toBeVisible();
  await expect(page.getByText('Na listopad 2026 nie ma jeszcze planu.')).toBeVisible();
  await expect(page.getByRole('button', { name: /Skopiuj plan/ })).toHaveCount(0);
});
