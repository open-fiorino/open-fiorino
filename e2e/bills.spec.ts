import { expect, type Page, test } from '@playwright/test';
import { mbankFile, noSidewaysScroll, signUp, uploadBank, viewLink } from './helpers';

type Row = Parameters<typeof mbankFile>[0][number];

const monthly = (title: string, who: string, dates: string[], amounts: number | number[]): Row[] =>
  dates.map((d, i) => [d, title, who, Array.isArray(amounts) ? amounts[i] : amounts]);

/** Half a year of an invented account, as it stands on 13 December 2026. */
function statement(loanPayment: number): Row[] {
  const shop: Row[] = [];
  for (let d = Date.UTC(2026, 5, 2); d < Date.UTC(2026, 11, 13); d += 5 * 86_400_000)
    shop.push([new Date(d).toISOString().slice(0, 10), 'BIEDRONKA 1234', '', -87.5]);
  return [
    ...monthly('NETFLIX.COM', '', ['2026-09-24', '2026-10-23', '2026-11-24'], -60),
    ...monthly('APPLE.COM/BILL', '', ['2026-09-05', '2026-10-05', '2026-11-05', '2026-12-05'], -4.99),
    ...monthly('APPLE.COM/BILL', '', ['2026-09-27', '2026-10-27', '2026-11-27'], [-39.99, -39.99, -49.99]),
    ...monthly('TAURON SPRZEDAZ', '', ['2026-06-10', '2026-08-10', '2026-10-10'], [-340, -362, -355]),
    ...monthly(
      'Wynagrodzenie',
      'Firma Przykład',
      ['2026-09-10', '2026-10-09', '2026-11-10', '2026-12-10'],
      12900,
    ),
    ...monthly('KURS ANGIELSKI', '', ['2026-06-05', '2026-07-05', '2026-08-05'], -85),
    ...monthly('RATA KREDYTU', '', ['2026-09-15', '2026-10-15', '2026-11-16', '2026-12-13'], -loanPayment),
    ...shop,
  ].sort((a, b) => b[0].localeCompare(a[0]));
}

interface Overview {
  bills: { id: number; name: string; next: string; previous: number | null; kind: string; monthly: number }[];
  proposals: {
    name: string;
    kind: string;
    amount: number;
    previous: number | null;
    cycle: string;
    anchor: string;
    pattern: string;
    accountId: number;
    categoryId: number | null;
  }[];
  events: { date: string; kind: string; name: string; amount: number }[];
  warnings: { prices: { name: string }[]; envelopes: { name: string; date: string; short: number }[] };
  buffer: Record<string, number> | null;
  totals: { monthly: number; yearly: number; upcoming: { count: number; amount: number } };
}

const overview = async (page: Page, day: string): Promise<Overview> =>
  (await page.request.get(`/api/bills?day=${day}`)).json();

async function start(page: Page) {
  await signUp(page);
  const loan = await page.request.post('/api/loans', {
    data: {
      name: 'Kredyt na mieszkanie',
      amount: 300000,
      firstDue: '2026-01-15',
      months: 300,
      rate: 6,
      kind: 'equal',
    },
  });
  expect(loan.ok()).toBe(true);
  const [{ payment }] = await (await page.request.get('/api/loans')).json();
  expect((await uploadBank(page.request, mbankFile(statement(payment)))).ok()).toBe(true);
  return payment as number;
}

const accept = (page: Page, p: Overview['proposals'][number], status = 'active') =>
  page.request.post('/api/bills', { data: { ...p, status } });

test('finds regular payments: other amounts, moved days, two of one company, not the ended one', async ({
  page,
}) => {
  await start(page);
  const o = await overview(page, '2026-12-14');
  const found = o.proposals.map((p) => [p.name, p.kind, p.cycle, p.amount, p.previous]);
  expect(found).toEqual([
    ['TAURON SPRZEDAZ', 'payment', 'bimonthly', 352.33, null],
    ['NETFLIX.COM', 'payment', 'monthly', 60, null],
    ['APPLE.COM/BILL', 'payment', 'monthly', 49.99, 39.99],
    ['APPLE.COM/BILL', 'payment', 'monthly', 4.99, null],
    ['Firma Przykład', 'income', 'monthly', 12900, null],
  ]);
  expect(o.bills).toEqual([]);
});

test('accepted and rejected proposals leave the list; a charge on the statement pays the due date', async ({
  page,
}) => {
  await start(page);
  const before = await overview(page, '2026-12-14');
  const pick = (name: string, amount?: number) =>
    before.proposals.find((p) => p.name === name && (amount === undefined || p.amount === amount))!;
  for (const [name, amount] of [['NETFLIX.COM'], ['APPLE.COM/BILL', 49.99], ['Firma Przykład']] as const)
    expect((await accept(page, pick(name, amount))).status()).toBe(201);
  expect((await accept(page, pick('TAURON SPRZEDAZ'), 'rejected')).status()).toBe(201);

  const after = await overview(page, '2026-12-14');
  expect(after.proposals.map((p) => [p.name, p.amount])).toEqual([['APPLE.COM/BILL', 4.99]]);
  expect(after.bills.map((b) => [b.name, b.next])).toEqual([
    ['APPLE.COM/BILL', '2026-12-27'],
    ['Firma Przykład', '2027-01-10'],
    ['NETFLIX.COM', '2026-12-24'],
  ]);
  expect(after.events.map((e) => [e.date, e.kind, e.name])).toEqual([
    ['2026-12-24', 'payment', 'NETFLIX.COM'],
    ['2026-12-27', 'price', 'APPLE.COM/BILL'],
    ['2027-01-10', 'income', 'Firma Przykład'],
  ]);
  expect(after.warnings.prices.map((w) => w.name)).toEqual(['APPLE.COM/BILL']);
  expect(after.totals).toMatchObject({
    monthly: 109.99,
    yearly: 1319.88,
    upcoming: { count: 2, amount: 109.99 },
  });

  const early = mbankFile([['2026-12-21', 'NETFLIX.COM', '', -60]], undefined, 'grudzien.csv');
  expect((await uploadBank(page.request, early)).ok()).toBe(true);
  const paid = await overview(page, '2026-12-14');
  expect(paid.events.some((e) => e.name === 'NETFLIX.COM')).toBe(false);
  expect(paid.bills.find((b) => b.name === 'NETFLIX.COM')!.next).toBe('2027-01-21');
});

test('a loan installment counts once, even when the statement has it too', async ({ page }) => {
  const payment = await start(page);
  const names = (o: Overview) => o.proposals.map((p) => p.name);
  expect(names(await overview(page, '2026-12-14'))).not.toContain('RATA KREDYTU');

  const paid = await overview(page, '2026-12-01');
  expect(paid.events.filter((e) => e.kind === 'loan')).toEqual([]);

  const coming = await overview(page, '2026-12-20');
  const loans = coming.events.filter((e) => e.kind === 'loan');
  expect(loans).toMatchObject([{ date: '2027-01-15', name: 'Kredyt na mieszkanie', amount: payment }]);
  expect(coming.events.filter((e) => e.amount === payment)).toHaveLength(1);
});

test('warns when an envelope cannot cover the coming payments', async ({ page }) => {
  await start(page);
  const o = await overview(page, '2026-12-14');
  const netflix = o.proposals.find((p) => p.name === 'NETFLIX.COM')!;
  expect(netflix.categoryId).not.toBeNull();
  await accept(page, netflix);
  await page.request.post('/api/envelopes', {
    data: {
      month: '2026-12',
      name: 'Subskrypcje',
      group: 'fixed',
      plan: 25,
      categoryIds: [netflix.categoryId],
    },
  });
  const warned = await overview(page, '2026-12-14');
  expect(warned.warnings.envelopes).toEqual([
    { envelopeId: expect.any(Number), name: 'Subskrypcje', date: '2026-12-24', short: 39.99 },
  ]);
  expect(warned.buffer).toBeNull();

  await page.request.post('/api/envelopes', {
    data: { month: '2026-12', name: 'Bufor', group: 'daily', plan: 100, buffer: true },
  });
  expect((await overview(page, '2026-12-14')).buffer).toEqual({ '2026-12': 100, '2027-01': 100 });
  const [w] = warned.warnings.envelopes as { envelopeId: number; short: number }[];
  const covered = await page.request.post('/api/envelopes/cover', {
    data: { month: '2026-12', id: w.envelopeId, amount: w.short },
  });
  expect((await covered.json()).left).toBe(60.01);
  const after = await overview(page, '2026-12-14');
  expect(after.warnings.envelopes).toEqual([]);
  expect(after.buffer).toEqual({ '2026-12': 60.01, '2027-01': 60.01 });
});

/** Today in the server's terms, moved by days or months. */
const day = (days = 0, months = 0) => {
  const d = new Date();
  d.setUTCMonth(d.getUTCMonth() + months, Math.min(d.getUTCDate(), 28));
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
};

test('accept a proposal and walk the calendar with the keyboard @phone', async ({ page }) => {
  await signUp(page);
  const rows: Row[] = [
    ...monthly('NETFLIX.COM', '', [day(5, -3), day(5, -2), day(5, -1)], -60),
    ...monthly('SILOWNIA KARNET', '', [day(9, -3), day(9, -2), day(9, -1)], -149),
  ];
  expect((await uploadBank(page.request, mbankFile(rows))).ok()).toBe(true);
  await page.goto('/bills');
  await expect(page.getByRole('heading', { name: 'Płatności', level: 1 })).toBeVisible();

  // The calendar only counts them; the list to confirm stands where the confirmed ones are.
  await expect(page.getByText('nowe stałe płatności do potwierdzenia: 2 propozycje.')).toBeVisible();
  await expect(page.locator('app-bill-proposal')).toHaveCount(0);
  await page.getByRole('link', { name: 'Zobacz propozycje' }).click();
  await expect(page).toHaveURL(/\/bills\/regular$/);
  await expect(page.locator('app-bill-proposal')).toHaveCount(2);
  await expect(page.getByText('Potwierdzone płatności pojawią się tutaj.')).toBeVisible();
  await noSidewaysScroll(page);

  const proposal = page.locator('app-bill-proposal').filter({ hasText: 'NETFLIX.COM' });
  await proposal.getByRole('button', { name: 'Zatwierdź' }).click();
  await expect(page.getByText('NETFLIX.COM jest na liście stałych płatności.')).toBeVisible();
  await page
    .locator('app-bill-proposal')
    .filter({ hasText: 'SILOWNIA' })
    .getByRole('button', { name: 'Odrzuć' })
    .click();
  await expect(page.getByText('SILOWNIA KARNET nie wróci jako propozycja.')).toBeVisible();
  await expect(page.locator('app-bill-proposal')).toHaveCount(0);
  await expect(page.locator('ui-table').getByRole('button', { name: 'NETFLIX.COM' })).toBeVisible();

  await viewLink(page, 'Najbliższe 30 dni').click();
  await expect(page.getByText(/do potwierdzenia/)).toHaveCount(0);
  const days = page.getByRole('group', { name: 'Dni' });
  const chosen = days.locator('[aria-pressed=true]');
  await expect(chosen).toContainText(/Płatność NETFLIX\.COM −60,00/);
  await expect(page.locator('.chosen app-event-list')).toContainText('NETFLIX.COM');
  await chosen.focus();
  await page.keyboard.press('ArrowRight');
  await expect(days.locator('[aria-pressed=true]')).toBeFocused();
  await expect(page.locator('.chosen')).toContainText('Brak płatności.');
  await page.keyboard.press('Home');
  await expect(days.locator('button').first()).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('End');
  await expect(days.locator('button').last()).toBeFocused();
  await noSidewaysScroll(page);

  await page.getByRole('button', { name: 'Lista' }).click();
  await expect(page).toHaveURL(/view=list/);
  await expect(page.locator('.chosen app-event-list')).toContainText('NETFLIX.COM');
});

test('add a regular payment by hand and remove it', async ({ page }) => {
  await signUp(page);
  await page.goto('/bills');
  await page.getByRole('button', { name: 'Dodaj stałą płatność' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nazwa').fill('Czynsz');
  await dialog.getByLabel('Kwota').fill('820');
  await dialog.getByLabel('Następna płatność').fill(day(3));
  await dialog.getByRole('button', { name: 'Dodaj' }).click();
  await expect(page.getByText('Czynsz jest na liście stałych płatności.')).toBeVisible();
  await viewLink(page, 'Stałe płatności').click();
  await expect(page.getByText(/1.płatność, średnio 820,00.zł miesięcznie/)).toBeVisible();

  await page.locator('ui-table').getByRole('button', { name: 'Czynsz' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Usuń z listy' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Usuń na pewno' }).click();
  await expect(page.getByText('Czynsz usunięte z listy.')).toBeVisible();
  await expect(page.getByText('Nie ma jeszcze stałych płatności')).toBeVisible();
});

test('a dearer payment and an envelope too small for it are said under the calendar @phone', async ({
  page,
}) => {
  await signUp(page);
  const due = day(5);
  const rows = monthly('NETFLIX.COM', '', [day(5, -3), day(5, -2), day(5, -1)], [-45, -45, -60]);
  expect((await uploadBank(page.request, mbankFile(rows))).ok()).toBe(true);
  const [netflix] = (await overview(page, day())).proposals;
  expect((await accept(page, netflix)).ok()).toBe(true);
  const envelope = (data: object) =>
    page.request.post('/api/envelopes', { data: { month: due.slice(0, 7), group: 'fixed', ...data } });
  await envelope({ name: 'Subskrypcje', plan: 25, categoryIds: [netflix.categoryId] });

  await page.goto('/bills');
  const card = page.locator('ui-card').filter({ hasText: 'Warto sprawdzić' });
  await expect(card).toContainText(/NETFLIX\.COM drożeje z 45,00\szł do 60,00\szł\./);
  await expect(card).toContainText(/zabraknie 35,00\szł w kopercie Subskrypcje\./);
  await expect(card.getByRole('link', { name: 'Otwórz koperty' })).toBeVisible();

  await envelope({ name: 'Bufor', group: 'daily', plan: 100, buffer: true });
  await page.reload();
  await card.getByRole('button', { name: /Dołóż 35,00\szł z Bufora/ }).click();
  await expect(card).toContainText(/brakowało 35,00\szł w kopercie Subskrypcje\./);
  await expect(card).toContainText(/Dołożone 35,00\szł z Bufora, zostało w nim 65,00\szł\./);
  await noSidewaysScroll(page);
  await card.getByRole('button', { name: 'Cofnij' }).click();
  await expect(card).toContainText(/zabraknie 35,00\szł w kopercie Subskrypcje\./);
});
