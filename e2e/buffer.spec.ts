import { expect, type Page, test } from '@playwright/test';
import { joinHousehold, mbankFile, noSidewaysScroll, signUp, sql, uploadBank } from './helpers';

/** December: 7 200 zł income; Transport is 20 zł and Restaurants 26,50 zł over plan. */
const ROWS: Parameters<typeof mbankFile>[0] = [
  ['2026-12-18', 'BIEDRONKA 1234', '', -412.3],
  ['2026-12-14', 'ORLEN STACJA 12', '', -260],
  ['2026-12-08', 'KFC Centrum', '', -96.5],
  ['2026-12-03', 'NETFLIX.COM', '', -60],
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

interface Month {
  envelopes: { id: number; name: string; plan: number; left: number; over: boolean }[];
  totals: { plan: number; left: number; over: number };
  buffer: { id: number; plan: number; left: number; deficit: number } | null;
  inflow: { income: number; free: number } | null;
  hasPlan: boolean;
}

const month = async (page: Page, m = '2026-12'): Promise<Month> =>
  (await page.request.get(`/api/envelopes?month=${m}`)).json();

async function start(page: Page, buffer: number | null = 300) {
  await signUp(page);
  expect((await uploadBank(page.request, mbankFile(ROWS))).ok()).toBe(true);
  const proposal = await (await page.request.get('/api/envelopes/proposal?month=2026-12')).json();
  await page.request.post('/api/envelopes/start', { data: { month: '2026-12', items: proposal.items } });
  if (buffer !== null) {
    const r = await page.request.post('/api/envelopes', {
      data: { month: '2026-12', name: 'Bufor', group: 'daily', plan: buffer, buffer: true },
    });
    expect(r.ok()).toBe(true);
  }
}

const cents = (xs: number[]) => xs.reduce((s, x) => s + Math.round(x * 100), 0);

test('cover the overspend from the Buffer and undo it @phone', async ({ page }) => {
  await signUp(page);
  expect((await uploadBank(page.request, mbankFile(ROWS))).ok()).toBe(true);
  const proposal = await (await page.request.get('/api/envelopes/proposal?month=2026-12')).json();
  await page.request.post('/api/envelopes/start', { data: { month: '2026-12', items: proposal.items } });
  const before = await month(page);

  await page.goto('/envelopes?month=2026-12');
  await page.getByRole('button', { name: 'Nowa koperta' }).click();
  const form = page.getByRole('dialog');
  await form.getByLabel('Nazwa').fill('Bufor');
  await form.getByLabel('Plan').fill('300');
  await form.getByText('To jest Bufor').click();
  await expect(form.getByText('Kategorie, które liczą się do koperty')).toBeHidden();
  await form.getByRole('button', { name: 'Dodaj kopertę' }).click();

  await expect(page.getByRole('region', { name: 'Bufor' }).getByText(/300,00\szł/)).toBeVisible();
  await expect(page.getByText(/5\s860,00\szł wpływów bez koperty/)).toBeVisible();
  await noSidewaysScroll(page);

  await page.getByRole('button', { name: /Dołóż 46,50\szł z Bufora/ }).click();
  await expect(page.getByText(/Dołożone 46,50\szł z Bufora, zostało w nim 253,50\szł/)).toBeVisible();
  await expect(page.getByText('Wszystko w planie')).toBeHidden();
  await expect(page.getByRole('button', { name: /^Transport/ })).toHaveAccessibleName(/0,00\szł/);
  await noSidewaysScroll(page);

  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(page.getByRole('button', { name: /Dołóż 46,50\szł z Bufora/ })).toBeVisible();
  const after = await month(page);
  expect(after.envelopes).toEqual(before.envelopes);
  expect(after.buffer?.left).toBe(300);
});

test('undo brings every plan back exactly, and the Buffer stays outside the spending plan', async ({
  page,
}) => {
  await start(page);
  const before = await month(page);
  expect(before.totals.plan).toBe(1040);
  expect(before.envelopes.map((e) => e.name)).not.toContain('Bufor');
  expect(before.buffer).toMatchObject({ plan: 300, left: 300, deficit: 46.5 });

  const covered = await (
    await page.request.post('/api/envelopes/cover', { data: { month: '2026-12' } })
  ).json();
  expect(covered).toMatchObject({ total: 46.5, left: 253.5 });
  const mid = await month(page);
  expect(mid.totals.over).toBe(0);
  expect(cents([mid.totals.plan, mid.buffer!.plan])).toBe(cents([1040, 300]));
  const day = await (await page.request.get('/api/dashboard?day=2026-12-20')).json();
  expect(day.budget.buffer.left).toBe(253.5);
  expect(day.budget.left).toBe(mid.totals.left);

  const undo = await page.request.post('/api/envelopes/uncover', {
    data: { month: '2026-12', moves: covered.moves },
  });
  expect(undo.ok()).toBe(true);
  expect(await month(page)).toEqual(before);
});

test('a small Buffer gives what it has; two covers at once never take it below zero', async ({ page }) => {
  await start(page, 30);
  const m = await month(page);
  expect(m.buffer!.deficit).toBe(46.5);
  const over = m.envelopes.filter((e) => e.over);
  expect(over).toHaveLength(2);

  const answers = await Promise.all(
    over.map((e) =>
      page.request.post('/api/envelopes/cover', { data: { month: '2026-12', id: e.id, amount: 25 } }),
    ),
  );
  expect(answers.every((r) => r.ok())).toBe(true);
  const given = (await Promise.all(answers.map((r) => r.json()))).map((r) => r.total);
  expect(cents(given)).toBe(3000);
  const after = await month(page);
  expect(after.buffer!.left).toBe(0);
  expect(cents([after.totals.plan])).toBe(cents([1040, 30]));

  const empty = await page.request.post('/api/envelopes/cover', { data: { month: '2026-12' } });
  expect(empty.status()).toBe(400);
  expect((await empty.json()).message).toBe('Bufor jest pusty.');
});

test('income split and the next month keep the sums of the plan', async ({ page }) => {
  await start(page);
  const m = await month(page);
  expect(m.inflow).toEqual({ income: 7200, free: 5860 });
  const food = m.envelopes.find((e) => e.name === 'Jedzenie i zakupy')!;

  const tooMuch = await page.request.post('/api/envelopes/distribute', {
    data: { month: '2026-12', items: [{ id: food.id, amount: 6000 }] },
  });
  expect(tooMuch.status()).toBe(400);
  const split = await page.request.post('/api/envelopes/distribute', {
    data: {
      month: '2026-12',
      items: [
        { id: food.id, amount: 100 },
        { id: m.buffer!.id, amount: 200 },
      ],
    },
  });
  expect(await split.json()).toEqual({ total: 300, left: 5560 });
  const dec = await month(page);
  expect(dec.inflow!.free).toBe(5560);
  expect(cents([dec.totals.plan, dec.buffer!.plan, dec.inflow!.free])).toBe(cents([7200]));

  const leftover = cents(dec.envelopes.map((e) => Math.max(0, e.left)));
  const plans = dec.envelopes.map((e) => ({ id: e.id, plan: e.name === 'Transport' ? 260 : e.plan }));
  const next = await page.request.post('/api/envelopes/next', {
    data: { month: '2026-12', plans, rest: 'buffer' },
  });
  expect(next.ok()).toBe(true);
  const jan = await month(page, '2027-01');
  expect(cents([jan.totals.plan])).toBe(cents(plans.map((p) => p.plan)));
  expect(cents([jan.buffer!.plan])).toBe(cents([dec.buffer!.left]) + leftover);
  expect(jan.inflow!.free).toBe(0);

  await page.request.post('/api/envelopes/next', { data: { month: '2026-12', plans, rest: 'keep' } });
  const kept = await month(page, '2027-01');
  expect(cents([kept.totals.plan])).toBe(cents(plans.map((p) => p.plan)) + leftover);
  expect(kept.buffer!.plan).toBe(dec.buffer!.left);
  expect(cents([kept.totals.plan, kept.buffer!.plan])).toBe(cents([jan.totals.plan, jan.buffer!.plan]));

  const feb = await month(page, '2027-02');
  expect(feb.buffer!.plan).toBe(kept.buffer!.plan);
});

test('income without an envelope is split on the screen: gaps first, then own amounts @phone', async ({
  page,
}) => {
  await start(page);
  await page.goto('/envelopes?month=2026-12');
  await page.getByRole('button', { name: 'Rozdziel', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Rozdziel wpływy bez koperty' });
  await dialog.getByRole('button', { name: 'Pokryj braki w planie' }).click();
  await expect(dialog.getByLabel('Dołóż do: Transport')).toHaveValue('20');
  await expect(dialog.getByRole('status')).toContainText(/5\s813,50\szł/);

  await dialog.getByLabel('Dołóż do: Bufor').fill('6000');
  await expect(dialog.getByRole('status')).toContainText(/−186,50\szł/);
  await expect(dialog.getByRole('button', { name: 'Rozdziel' })).toBeDisabled();
  await dialog.getByLabel('Dołóż do: Bufor').fill('13.5');
  await dialog.getByRole('button', { name: 'Rozdziel' }).click();
  await expect(page.getByText(/Rozdzielone 60,00\szł\. Bez koperty zostaje 5\s800,00\szł\./)).toBeVisible();
  await noSidewaysScroll(page);
  const m = await month(page);
  expect(m.totals.over).toBe(0);
  expect(m.buffer!.plan).toBe(313.5);
  expect(m.inflow!.free).toBe(5800);
});

test('a household without a Buffer sees no change', async ({ page }) => {
  await start(page, null);
  const m = await month(page);
  expect(m.buffer).toBeNull();
  expect(m.inflow).toBeNull();
  await page.goto('/envelopes?month=2026-12');
  await expect(page.getByText(/2\skoperty ponad plan/)).toBeVisible();
  await expect(page.getByText(/Bufor/)).toHaveCount(0);
  await expect(page.getByText(/wpływów bez koperty/)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /Plan na/ })).toHaveCount(0);
  expect((await page.request.post('/api/envelopes/cover', { data: { month: '2026-12' } })).status()).toBe(
    400,
  );
});

test('with 50/30/20 the Buffer does not show', async ({ page }) => {
  await start(page);
  expect((await page.request.put('/api/savings', { data: { budget: '503020' } })).ok()).toBe(true);
  const m = await month(page);
  expect(m.buffer).toBeNull();
  expect(m.envelopes.map((e) => e.name)).not.toContain('Bufor');
  const r = await page.request.post('/api/envelopes/cover', { data: { month: '2026-12' } });
  expect(r.status()).toBe(400);
});

async function janRows(page: Page) {
  const dec = await month(page);
  const ids = [...dec.envelopes.map((e) => e.id), dec.buffer!.id];
  return sql<{ id: number; amount: number; carried: number }>(
    `SELECT envelope_id::int AS id, amount::float AS amount, carried::float AS carried FROM envelope_plans
     WHERE month = '2027-01-01' AND envelope_id = ANY($1::bigint[]) ORDER BY 1`,
    [ids],
  );
}

test('undo the plan of the next month from the keyboard, also when there was no plan @phone', async ({
  page,
}) => {
  await start(page);
  expect(await janRows(page)).toEqual([]);

  await page.goto('/envelopes?month=2026-12');
  await page.getByRole('button', { name: 'Plan na styczeń 2027' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Plan na styczeń 2027: Transport').fill('260');
  await dialog.getByText('Trafia do Bufora').click();
  await dialog.getByRole('button', { name: 'Ustaw plan na styczeń 2027' }).click();
  const notice = page.locator('ui-notice').filter({ hasText: 'Plan na styczeń 2027 ustawiony' });
  await expect(notice).toBeVisible();
  expect((await janRows(page)).length).toBeGreaterThan(0);
  await noSidewaysScroll(page);

  await notice.getByRole('button', { name: 'Cofnij' }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByText('Plan na styczeń 2027 cofnięty. Jest taki jak wcześniej.')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Cofnij' })).toHaveCount(0);
  expect(await janRows(page)).toEqual([]);
  expect((await month(page, '2027-01')).hasPlan).toBe(false);
});

test('undo puts back the earlier plan and the decision about the rest', async ({ page }) => {
  await start(page);
  const dec = await month(page);
  const plans = dec.envelopes.map((e) => ({ id: e.id, plan: e.plan }));
  await page.request.post('/api/envelopes/next', { data: { month: '2026-12', plans, rest: 'keep' } });
  const before = await janRows(page);
  const view = await month(page, '2027-01');

  const changed = plans.map((p) => ({ ...p, plan: p.plan + 15 }));
  const next = await page.request.post('/api/envelopes/next', {
    data: { month: '2026-12', plans: changed, rest: 'buffer' },
  });
  const { undo } = await next.json();
  expect(await janRows(page)).not.toEqual(before);

  const r = await page.request.post('/api/envelopes/next/undo', { data: { id: undo } });
  expect(r.ok()).toBe(true);
  expect(await janRows(page)).toEqual(before);
  expect(await month(page, '2027-01')).toEqual(view);
  expect((await page.request.post('/api/envelopes/next/undo', { data: { id: undo } })).status()).toBe(404);
});

test('undo keeps a change another person made after the plan was set', async ({ browser }) => {
  const [ola, jan] = await Promise.all([browser.newPage(), browser.newPage()]);
  await start(ola);
  const { householdId } = await (await ola.request.get('/api/auth/me')).json();
  await signUp(jan);
  await joinHousehold(jan, householdId, 'owner');

  const dec = await month(ola);
  const plans = dec.envelopes.map((e) => ({ id: e.id, plan: e.plan }));
  const { undo } = await (
    await ola.request.post('/api/envelopes/next', { data: { month: '2026-12', plans, rest: 'keep' } })
  ).json();
  const transport = dec.envelopes.find((e) => e.name === 'Transport')!;
  const edit = await jan.request.patch(`/api/envelopes/${transport.id}`, {
    data: { month: '2027-01', plan: 999 },
  });
  expect(edit.ok()).toBe(true);
  const set = await janRows(ola);

  const r = await ola.request.post('/api/envelopes/next/undo', { data: { id: undo } });
  expect(r.status()).toBe(409);
  expect((await r.json()).message).toBe(
    'Po ustawieniu planu ktoś zmienił koperty: Transport. Cofnięcie niczego nie zmieniło, popraw plan ręcznie.',
  );
  expect(await janRows(ola)).toEqual(set);
  expect(set.find((x) => x.id === transport.id)!.amount).toBe(999);
  await ola.close();
  await jan.close();
});

test('back to another month drops the cover notice and its undo', async ({ page }) => {
  await start(page);
  await page.goto('/envelopes?month=2026-11');
  const picker = page.getByRole('group', { name: 'Wybierz miesiąc' });
  await expect(picker).toContainText('listopad 2026');
  await picker.getByRole('button', { name: 'Następny miesiąc' }).click();
  await expect(picker).toContainText('grudzień 2026');

  await page.getByRole('button', { name: /Dołóż 46,50\szł z Bufora/ }).click();
  await expect(page.getByText(/Dołożone 46,50\szł z Bufora/)).toBeVisible();

  await page.goBack();
  await expect(picker).toContainText('listopad 2026');
  await expect(page.getByText(/Dołożone 46,50\szł z Bufora/)).toBeHidden();
  await expect(page.getByRole('button', { name: 'Cofnij' })).toBeHidden();
});
