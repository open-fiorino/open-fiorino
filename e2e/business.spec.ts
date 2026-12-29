import { randomUUID } from 'node:crypto';
import { type Browser, expect, type Page } from '@playwright/test';
import { joinHousehold, mbankFile, setLevel, signUp, uploadBank } from './helpers';
import { onDay } from './on-day';

const HOME = '11 1140 2004 0000 3002 0000 0001';
const FIRM = '22 1140 2004 0000 3002 0000 0002';
const DAY = '2026-12-22';

/** The story is told on 2026-12-22. */
const test = onDay(DAY);

/** An invented household account and a business account, as on 22 December 2026. */
async function accounts(page: Page) {
  const home = await uploadBank(
    page.request,
    mbankFile(
      [
        ['2026-12-10', 'Wypłata z firmy', 'Ola', 9000],
        ['2026-12-08', 'BIEDRONKA 1234', '', -200],
      ],
      HOME,
      'dom.csv',
    ),
  );
  const firm = await uploadBank(
    page.request,
    mbankFile(
      [
        ['2026-12-20', 'JPK VAT 11/2026', 'Urząd Skarbowy', -4600],
        ['2026-12-10', 'Wypłata do domu', 'Ola', -9000],
        ['2026-12-05', 'Faktura 12/2026', 'Klient Przykład', 24_600],
        ['2026-11-20', 'ZUS składki', 'ZUS', -1926.76],
        ['2026-11-10', 'Biuro rachunkowe', 'Biuro', -250],
        ['2026-11-05', 'Faktura 11/2026', 'Klient Przykład', 24_600],
        ['2026-10-10', 'Biuro rachunkowe', 'Biuro', -250],
        ['2026-09-10', 'Biuro rachunkowe', 'Biuro', -250],
      ],
      FIRM,
      'firma.csv',
    ),
  );
  const homeId: number = (await home.json()).accountId;
  const firmId: number = (await firm.json()).accountId;
  expect(
    (
      await page.request.patch(`/api/bank/accounts/${firmId}`, {
        data: { balance: 41_300, balanceDate: DAY },
      })
    ).ok(),
  ).toBe(true);
  return { homeId, firmId };
}

const firm = (accountId: number | null, extra: Record<string, unknown> = {}) => ({
  name: 'JDG Oli',
  accountId,
  tax: 'linear',
  zus: 'full',
  vat: 'monthly',
  ...extra,
});

test('a business keeps its money out of the household budget and pays out as income', async ({ page }) => {
  await signUp(page);
  const { firmId } = await accounts(page);
  const report = async () => (await (await page.request.get('/api/reports/2026')).json()).flow.total;
  const envelopes = async () =>
    (await (await page.request.get('/api/envelopes?month=2026-12')).json()).unassigned.amount;
  const savings = async () => (await (await page.request.get(`/api/dashboard?day=${DAY}`)).json()).accounts;

  expect(await report()).toMatchObject({ income: 49_200 });
  const r = await page.request.post('/api/businesses', { data: firm(firmId) });
  expect(r.ok()).toBe(true);

  expect(await report()).toMatchObject({ income: 9000, expenses: 200 });
  expect(await envelopes()).toBe(200);
  expect(JSON.stringify(await savings())).not.toContain('41300');
  const tx = await (await page.request.get('/api/bank/transactions?kind=transfer')).json();
  expect(tx.items).toEqual([]);

  const accountsList = await (await page.request.get('/api/bank/accounts')).json();
  expect(accountsList.find((a: { id: number }) => a.id === firmId).business).toBe(true);
});

test('the safe payout is the balance minus taxes, ZUS and two months of costs', async ({ page }) => {
  await signUp(page);
  const { firmId } = await accounts(page);
  const { id } = await (await page.request.post('/api/businesses', { data: firm(firmId) })).json();
  await page.request.post(`/api/businesses/${id}/leases`, {
    data: {
      name: 'Leasing auta',
      lessor: 'Leasing Przykład',
      firstDue: '2025-06-15',
      months: 36,
      installment: 1420,
      buyout: 1190,
    },
  });
  const d = await (await page.request.get(`/api/businesses/${id}?day=${DAY}`)).json();
  expect(d.balance).toBe(41_300);
  expect(d.payout).toBe(9000);
  const f = d.full;
  expect(f.rules.year).toBe(2026);
  expect(f.rules.sources.length).toBeGreaterThan(0);
  const kinds = f.payments.map((p: { kind: string; date: string }) => `${p.kind} ${p.date}`);
  expect(kinds).toEqual(['lease 2027-01-15', 'zus 2027-01-20', 'pit 2027-01-20', 'vat 2027-01-25']);
  expect(f.payments.find((p: { kind: string }) => p.kind === 'vat').amount).toBe(4600);
  const taxes = f.payments.filter((p: { kind: string }) => p.kind !== 'lease');
  const reserve = taxes.reduce((s: number, p: { amount: number }) => s + p.amount, 0);
  expect(f.reserve).toBeCloseTo(reserve, 2);
  expect(f.costs).toBeCloseTo(250 + f.social.total + f.health, 2);
  expect(f.safe).toBeCloseTo(41_300 - f.reserve - 2 * f.costs, 2);
  expect(f.payments.every((p: { covered: boolean }) => p.covered)).toBe(true);
  expect(f.leases[0]).toMatchObject({ paid: 19, left: 17, rest: 24_140, end: '2028-05-15', buyout: 1190 });
  expect(f.history.months.map((m: { revenue: number | null }) => m.revenue)).toEqual([
    null,
    null,
    0,
    0,
    20_000,
    20_000,
  ]);
  expect(f.history).toMatchObject({ revenue: 40_000, payouts: 9000, share: 0.225 });
});

test('a deadline is marked only when money for it is missing', async ({ page }) => {
  await signUp(page);
  const { firmId } = await accounts(page);
  await page.request.post('/api/businesses', { data: firm(firmId) });
  await page.goto('/businesses');
  const due = page.locator('.due li');
  await expect(due.first()).toBeVisible();
  await expect(page.locator('.due')).not.toContainText(/brakuje|odłożone/);
  await page.request.patch(`/api/bank/accounts/${firmId}`, { data: { balance: 100, balanceDate: DAY } });
  await page.reload();
  await expect(due.last()).toContainText(/brakuje/);
});

test('the reserve follows the tax form, ZUS and VAT settings', async ({ page }) => {
  await signUp(page);
  const { firmId } = await accounts(page);
  const { id } = await (await page.request.post('/api/businesses', { data: firm(firmId) })).json();
  const reserveWith = async (extra: Record<string, unknown>) => {
    expect((await page.request.put(`/api/businesses/${id}`, { data: firm(firmId, extra) })).ok()).toBe(true);
    return (await (await page.request.get(`/api/businesses/${id}?day=${DAY}`)).json()).full;
  };
  const exempt = await reserveWith({ tax: 'lump', lumpRate: 12, zus: 'start', vat: 'exempt' });
  expect(exempt.payments.map((p: { kind: string }) => p.kind)).toEqual(['zus', 'pit']);
  expect(exempt.health).toBe(498.35);
  const quarterly = await reserveWith({ tax: 'scale', zus: 'small_plus', zusBase: 3000, vat: 'quarterly' });
  expect(quarterly.social.total).toBe(949.2);
  expect(quarterly.payments.find((p: { kind: string }) => p.kind === 'vat')).toMatchObject({
    date: '2027-01-25',
    period: '2026-Q4',
  });

  const wrong = await page.request.put(`/api/businesses/${id}`, {
    data: firm(firmId, { tax: 'lump', lumpRate: 7 }),
  });
  expect(wrong.status()).toBe(400);
  expect((await wrong.json()).fields.lumpRate).toBeTruthy();
  const noBase = await page.request.put(`/api/businesses/${id}`, {
    data: firm(firmId, { zus: 'small_plus' }),
  });
  expect((await noBase.json()).fields.zusBase).toBeTruthy();
  const next = await (await page.request.get(`/api/businesses/${id}?day=2027-02-10`)).json();
  expect(next.full.rules).toBeNull();
  expect(next.full.safe).toBeNull();
});

test('one account belongs to one business', async ({ page }) => {
  await signUp(page);
  const { firmId } = await accounts(page);
  expect((await page.request.post('/api/businesses', { data: firm(firmId) })).ok()).toBe(true);
  const again = await page.request.post('/api/businesses', { data: firm(firmId, { name: 'Druga' }) });
  expect(again.status()).toBe(400);
  expect((await again.json()).fields.accountId).toBeTruthy();
});

async function person(browser: Browser, name: string) {
  const page = await browser.newPage();
  const r = await page.request.post('/api/auth/register', {
    data: { email: `${randomUUID()}@example.com`, password: 'correct-horse', name },
  });
  return { page, me: await r.json() };
}

test('other people see a business as they see its account', async ({ browser }) => {
  const ola = await person(browser, 'Ola');
  const jan = await person(browser, 'Jan');
  const kuba = await person(browser, 'Kuba');
  await joinHousehold(jan.page, ola.me.householdId, 'importer');
  await joinHousehold(kuba.page, ola.me.householdId, 'child');
  const { firmId } = await accounts(ola.page);
  const { id } = await (await ola.page.request.post('/api/businesses', { data: firm(firmId) })).json();
  const get = (p: Page) => p.request.get(`/api/businesses/${id}?day=${DAY}`);
  const lease = { name: 'Auto', firstDue: '2026-01-15', months: 36, installment: 1000 };
  expect((await ola.page.request.post(`/api/businesses/${id}/leases`, { data: lease })).ok()).toBe(true);
  const leases = async (p: Page) => (await (await p.request.get('/api/businesses/leases')).json()).length;
  expect(await leases(jan.page)).toBe(1);
  expect(await leases(kuba.page)).toBe(0);

  const full = await (await get(jan.page)).json();
  expect(full.full).not.toBeNull();
  expect(full.business.canChange).toBe(false);
  expect((await jan.page.request.put(`/api/businesses/${id}`, { data: firm(firmId) })).status()).toBe(403);
  expect((await get(kuba.page)).status()).toBe(404);

  await setLevel(jan.me.id, 'bank', firmId, 'balance');
  await setLevel(kuba.me.id, 'bank', firmId, 'balance');
  expect(await leases(jan.page)).toBe(0);
  for (const p of [jan.page, kuba.page]) {
    const d = await (await get(p)).json();
    expect(d).toMatchObject({ balance: 41_300, payout: 9000, full: null });
    expect(d.business.level).toBe('balance');
  }

  await setLevel(jan.me.id, 'bank', firmId, 'hidden');
  expect((await get(jan.page)).status()).toBe(404);
  expect((await (await jan.page.request.get('/api/businesses')).json()).businesses).toEqual([]);
  for (const p of [ola, jan, kuba]) await p.page.close();
});

test('a business is added on its page and shows the safe payout and the lease @phone', async ({ page }) => {
  await signUp(page);
  await accounts(page);
  await page.goto('/businesses');
  await page.getByRole('button', { name: 'Dodaj firmę' }).first().click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Nazwa firmy').fill('JDG Oli');
  const account = dialog.getByLabel('Konto firmowe');
  await account.selectOption({
    label: (await account.locator('option', { hasText: '0002' }).textContent())!.trim(),
  });
  await dialog.getByLabel('Forma opodatkowania').selectOption({ label: 'Podatek liniowy (19%)' });
  await dialog.getByLabel('Składki ZUS').selectOption({ label: 'Pełny ZUS' });
  await dialog.getByLabel('VAT').selectOption({ label: 'Czynny, co miesiąc' });
  await dialog.getByRole('button', { name: 'Dodaj firmę' }).click();
  await expect(page.getByRole('heading', { name: 'Możesz bezpiecznie wypłacić' })).toBeVisible();
  await expect(page.getByText('Odłożone na podatki i ZUS')).toBeVisible();
  await expect(page.getByRole('heading', { name: /Do domu trafia \d+% przychodu/ })).toBeVisible();
  await expect(page.getByRole('slider', { name: /Przychód netto i wypłaty do domu/ })).toBeVisible();

  await page.getByRole('button', { name: 'Dodaj leasing' }).click();
  const lease = page.getByRole('dialog');
  await lease.getByLabel('Co jest w leasingu').fill('Samochód dostawczy');
  await lease.getByLabel('Firma leasingowa').fill('Leasing Przykład');
  await lease.getByLabel('Pierwsza rata').fill('2025-06-15');
  await lease.getByLabel('Liczba rat').fill('36');
  await lease.getByLabel('Rata miesięczna bez VAT').fill('1420');
  await lease.getByRole('button', { name: 'Dodaj leasing' }).click();
  await expect(page.getByRole('heading', { name: 'Samochód dostawczy' })).toBeVisible();
  await expect(page.getByText(/z 36 rat/)).toBeVisible();

  await page.getByRole('button', { name: 'Usuń leasing: Samochód dostawczy' }).click();
  await page.getByRole('button', { name: 'Anuluj' }).click();
  await page.getByRole('button', { name: 'Usuń leasing: Samochód dostawczy' }).click();
  await page.getByRole('button', { name: 'Usuń leasing na pewno' }).click();
  await expect(page.getByText('Leasing Samochód dostawczy usunięty.')).toBeVisible();
  await expect(page.getByText(/z 36 rat/)).toHaveCount(0);
});

test('a lease shows on the loans list marked as a business one, outside the household sums @phone', async ({
  page,
}) => {
  await signUp(page);
  const { firmId } = await accounts(page);
  const { id } = await (await page.request.post('/api/businesses', { data: firm(firmId) })).json();
  await page.request.post(`/api/businesses/${id}/leases`, {
    data: {
      name: 'Samochód dostawczy',
      lessor: 'Leasing Przykład',
      firstDue: '2025-06-15',
      months: 36,
      installment: 1420,
    },
  });

  await page.goto('/loans');
  await expect(page.getByRole('heading', { name: 'Leasing firm' })).toBeVisible();
  const card = page.locator('ui-card', { has: page.getByRole('heading', { name: 'Samochód dostawczy' }) });
  await expect(card.locator('ui-pill')).toHaveText('firma');
  await expect(card).toContainText('Leasing Przykład · JDG Oli');
  await expect(card).toContainText('nie budżet domu');
  await expect(page.getByText('Zobacz, ile zostało do spłaty')).toHaveCount(0);
  await card.getByRole('link', { name: 'Samochód dostawczy' }).click();
  await expect(page).toHaveURL(new RegExp(`/businesses\\?business=${id}`));

  expect(await (await page.request.get('/api/loans')).json()).toEqual([]);
  const dashboard = await (await page.request.get(`/api/dashboard?day=${DAY}`)).json();
  expect(dashboard.loans).toBeNull();
  const report = await (await page.request.get('/api/reports/2026')).json();
  expect(JSON.stringify(report.loans)).not.toContain('Samochód');
});
