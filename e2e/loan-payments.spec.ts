import { randomUUID } from 'node:crypto';
import { type Browser, expect, type Page, test } from '@playwright/test';
import {
  joinHousehold,
  mbankFile,
  noSidewaysScroll,
  setLevel,
  share,
  signUp,
  uploadBank,
  loanView,
} from './helpers';

/** 300 000 zł for 30 years at 7,2% in equal installments: 2 036,36 zł a month. */
const LOAN = {
  name: 'Mieszkanie',
  bank: 'Bank Przykładowy',
  amount: 300000,
  firstDue: '2024-01-15',
  months: 360,
  rate: 7.2,
  kind: 'equal',
};

const today = () => new Date().toISOString().slice(0, 10);
/** Today's day of the month, at most the 28th so every month has it. */
const dueDay = () => Math.min(Number(today().slice(8, 10)), 28);
const dueDate = () => `${today().slice(0, 8)}${String(dueDay()).padStart(2, '0')}`;

/** A statement with this month's installment, 1,5 zł off, and a purchase. */
const statement = (account = '11 1140 2004 0000 3002 0000 7001') =>
  mbankFile(
    [
      [dueDate(), 'SPLATA RATY KREDYTU HIPOT.', 'Bank Przykładowy', -2037.86],
      [dueDate(), 'Kawa', '', -12],
    ],
    account,
    'rata.csv',
  );

async function person(browser: Browser, name: string) {
  const page = await browser.newPage();
  const r = await page.request.post('/api/auth/register', {
    data: { email: `${randomUUID()}@example.com`, password: 'correct-horse', name },
  });
  expect(r.ok()).toBe(true);
  const me = await r.json();
  return { page, id: me.id as number, householdId: me.householdId as number };
}

const installmentTx = async (page: Page, account: number) =>
  (await (await page.request.get(`/api/bank/transactions?account=${account}`)).json()).items.find(
    (t: { amount: number }) => t.amount < -2000,
  ) as { id: number };

test('a loan with an account and a day recognises the installment and shows its split @phone', async ({
  page,
}) => {
  await signUp(page);
  const { accountId } = await (await uploadBank(page.request, statement())).json();
  await page.request.patch(`/api/bank/accounts/${accountId}`, { data: { name: 'Konto na raty' } });
  await page.request.post('/api/envelopes', {
    data: { month: today().slice(0, 7), name: 'Rata kredytu', group: 'fixed', plan: 2100, categoryIds: [] },
  });

  await page.goto('/loans/new');
  await page.getByLabel('Nazwa').fill(LOAN.name);
  await page.getByLabel('Kwota kredytu').fill(String(LOAN.amount));
  await page.getByLabel('Data pierwszej raty').fill(LOAN.firstDue);
  await page.getByRole('button', { name: 'Podam liczbę rat' }).click();
  await page.getByLabel('Liczba rat').fill(String(LOAN.months));
  await page.getByLabel('Oprocentowanie').fill(String(LOAN.rate));
  await page.getByLabel('Kto spłaca').selectOption({ label: 'Wspólnie' });
  await page.getByLabel('Konto, z którego schodzi rata').selectOption({ label: 'Konto na raty' });
  await page.getByLabel('Dzień pobrania raty').fill(String(dueDay()));
  await page.getByLabel('Koperta raty').selectOption({ label: 'Rata kredytu' });
  await noSidewaysScroll(page);
  await page.getByRole('button', { name: 'Zapisz kredyt' }).click();

  await expect(page.getByRole('heading', { name: 'Mieszkanie' })).toBeVisible();
  await expect(page.getByText('Zeszła', { exact: true })).toBeVisible();
  await expect(page.getByText(/Rata za \S+, pobrana/)).toBeVisible();
  await expect(page.getByText(/kapitał .+, odsetki .+ Z wyciągu: .+, Konto na raty/)).toBeVisible();
  await loanView(page, 'Umowa i zmiany');
  await expect(page.getByText(`rata pobierana ${dueDay()}. dnia miesiąca`)).toBeVisible();
  await expect(page.getByText('Wspólnie', { exact: true })).toBeVisible();
  await expect(page.getByText('Rata kredytu', { exact: true })).toBeVisible();
  await noSidewaysScroll(page);

  await page.goto('/transactions');
  await page.getByRole('button', { name: 'Szczegóły: SPLATA RATY KREDYTU HIPOT.' }).click();
  const dialog = page.getByRole('dialog', { name: 'Transakcja' });
  await expect(dialog.getByRole('heading', { name: 'Rata kredytu' })).toBeVisible();
  await expect(dialog.getByText('Kapitał', { exact: true })).toBeVisible();
  await expect(dialog.getByText('Odsetki', { exact: true })).toBeVisible();
  await expect(dialog.getByText('2 036,36 zł')).toBeVisible();
  await noSidewaysScroll(page);
  await dialog.getByRole('link', { name: 'Mieszkanie' }).click();
  await expect(page.getByRole('heading', { name: 'Mieszkanie' })).toBeVisible();
});

test('a person unpins the installment and pins it back', async ({ page }) => {
  await signUp(page);
  const { accountId } = await (await uploadBank(page.request, statement())).json();
  const { id } = await (
    await page.request.post('/api/loans', { data: { ...LOAN, accountId, dueDay: dueDay() } })
  ).json();
  const tx = await installmentTx(page, accountId);
  const coffee = (
    await (await page.request.get(`/api/bank/transactions?account=${accountId}`)).json()
  ).items.find((t: { amount: number }) => t.amount === -12);
  expect((await (await page.request.get(`/api/loans/${id}`)).json()).installment).toMatchObject({
    state: 'paid',
    pinned: false,
    tx: { id: tx.id },
  });

  expect((await page.request.delete(`/api/loans/${id}/payments/${tx.id}`)).status()).toBe(204);
  const unpinned = (await (await page.request.get(`/api/loans/${id}`)).json()).installment;
  expect(unpinned).toMatchObject({ pinned: true, tx: null });
  expect(unpinned.state).not.toBe('paid');
  expect((await (await page.request.get(`/api/loans/payment/${tx.id}`)).json()).payment).toBeNull();

  await page.goto('/transactions');
  await page.getByRole('button', { name: 'Szczegóły: Kawa' }).click();
  const dialog = page.getByRole('dialog', { name: 'Transakcja' });
  await dialog.getByText('To rata kredytu?').click();
  await dialog.getByLabel('Kredyt').selectOption({ label: 'Mieszkanie' });
  await dialog.getByRole('button', { name: 'Wskaż jako ratę' }).click();
  await expect(dialog.getByRole('heading', { name: 'Rata kredytu' })).toBeVisible();
  await expect(dialog.getByText(/wskazana ręcznie/)).toBeVisible();
  expect((await (await page.request.get(`/api/loans/${id}`)).json()).installment).toMatchObject({
    state: 'paid',
    pinned: true,
    tx: { id: coffee.id },
  });
});

/** The loan's installment of this month in the bills calendar, which shows only installments not yet paid. */
const inBills = async (page: Page, id: number) => {
  const day = new Date(Date.parse(dueDate()) - 86_400_000).toISOString().slice(0, 10);
  const { events } = await (await page.request.get(`/api/bills?day=${day}`)).json();
  return events.some(
    (e: { kind: string; loanId: number; date: string }) =>
      e.kind === 'loan' && e.loanId === id && e.date === dueDate(),
  );
};

test('a debit 1.5% off the installment is the installment on the loan page and in bills', async ({
  page,
}) => {
  await signUp(page);
  const file = mbankFile([[dueDate(), 'SPLATA RATY', 'Bank Przykładowy', -2066.91]], undefined, 'rata.csv');
  const { accountId } = await (await uploadBank(page.request, file)).json();
  const { id } = await (
    await page.request.post('/api/loans', { data: { ...LOAN, accountId, dueDay: dueDay() } })
  ).json();
  expect((await (await page.request.get(`/api/loans/${id}`)).json()).installment).toMatchObject({
    state: 'paid',
    pinned: false,
  });
  expect(await inBills(page, id)).toBe(false);
});

test('pinning and unpinning a debit outside the tolerance changes the loan page and bills alike', async ({
  page,
}) => {
  await signUp(page);
  const file = mbankFile([[dueDate(), 'Kawa', '', -12]], undefined, 'kawa.csv');
  const { accountId } = await (await uploadBank(page.request, file)).json();
  const { id } = await (
    await page.request.post('/api/loans', { data: { ...LOAN, accountId, dueDay: dueDay() } })
  ).json();
  const coffee = (await (await page.request.get(`/api/bank/transactions?account=${accountId}`)).json())
    .items[0] as { id: number };
  const installment = async () => (await (await page.request.get(`/api/loans/${id}`)).json()).installment;
  expect((await installment()).state).not.toBe('paid');
  expect(await inBills(page, id)).toBe(true);

  expect((await page.request.post(`/api/loans/${id}/payments`, { data: { txId: coffee.id } })).ok()).toBe(
    true,
  );
  expect(await installment()).toMatchObject({ state: 'paid', pinned: true, tx: { id: coffee.id } });
  expect(await inBills(page, id)).toBe(false);

  expect((await page.request.delete(`/api/loans/${id}/payments/${coffee.id}`)).status()).toBe(204);
  expect(await installment()).toMatchObject({ pinned: true, tx: null });
  expect(await inBills(page, id)).toBe(true);
});

test('a loan without the new fields looks and counts as before', async ({ page }) => {
  await signUp(page);
  await uploadBank(page.request, statement());
  const { id } = await (await page.request.post('/api/loans', { data: LOAN })).json();
  const d = await (await page.request.get(`/api/loans/${id}`)).json();
  expect(d.loan).toMatchObject({
    payer: null,
    accountId: null,
    dueDay: null,
    envelopeId: null,
    payerName: null,
    accountName: null,
    envelopeName: null,
  });
  expect(d.installment).toBeNull();
  const [row] = await (await page.request.get('/api/loans')).json();
  expect(row.payment).toBe(2036.36);

  await page.goto(`/loans/${id}`);
  await expect(page.getByRole('heading', { name: /Dziś do spłaty/ })).toBeVisible();
  await expect(page.getByText(/Rata za \S+,/)).toHaveCount(0);
  await loanView(page, 'Umowa i zmiany');
  await expect(page.getByRole('heading', { name: 'Umowa' })).toBeVisible();
  await expect(page.getByText('Kto spłaca')).toHaveCount(0);
  await expect(page.getByText('Konto raty')).toHaveCount(0);
  await expect(page.getByText(/Rata za \S+,/)).toHaveCount(0);
});

test('a person without access to the installment account sees neither its name nor its transactions', async ({
  browser,
}) => {
  const ola = await person(browser, 'Ola');
  const jan = await person(browser, 'Jan');
  await joinHousehold(jan.page, ola.householdId, 'owner');
  const o = ola.page.request;
  const { accountId } = await (await uploadBank(o, statement('11 1140 2004 0000 3002 0000 7002'))).json();
  await o.patch(`/api/bank/accounts/${accountId}`, { data: { name: 'Tajne konto Oli' } });
  await setLevel(jan.id, 'bank', accountId, 'hidden');
  const { id } = await (
    await o.post('/api/loans', { data: { ...LOAN, payer: ola.id, accountId, dueDay: dueDay() } })
  ).json();
  await share('loan', id);
  const tx = await installmentTx(ola.page, accountId);

  const seen = await (await jan.page.request.get(`/api/loans/${id}`)).json();
  expect(seen.loan).toMatchObject({ payerName: 'Ola', accountId: null, accountName: null });
  expect(seen.installment).toBeNull();
  expect(JSON.stringify(seen)).not.toContain('Tajne');
  expect(JSON.stringify(await (await jan.page.request.get('/api/loans')).json())).not.toContain('Tajne');
  const choices = await (await jan.page.request.get('/api/loans/choices')).json();
  expect(choices.accounts.map((a: { id: number }) => a.id)).not.toContain(accountId);
  expect((await jan.page.request.get(`/api/loans/payment/${tx.id}`)).status()).toBe(404);
  expect((await jan.page.request.post(`/api/loans/${id}/payments`, { data: { txId: tx.id } })).status()).toBe(
    404,
  );
  expect((await jan.page.request.post('/api/loans', { data: { ...LOAN, accountId } })).status()).toBe(404);

  await jan.page.goto(`/loans/${id}?view=terms`);
  await expect(jan.page.getByRole('heading', { name: 'Umowa' })).toBeVisible();
  await expect(jan.page.getByText('Tajne konto Oli')).toHaveCount(0);
  await expect(jan.page.getByText('Konto raty')).toHaveCount(0);

  const { id: _, ...body } = seen.loan;
  expect((await jan.page.request.put(`/api/loans/${id}`, { data: { ...body, dueDay: 3 } })).status()).toBe(
    204,
  );
  const kept = (await (await o.get(`/api/loans/${id}`)).json()).loan;
  expect(kept).toMatchObject({ accountId, accountName: 'Tajne konto Oli', dueDay: 3 });
  await ola.page.close();
  await jan.page.close();
});

test('installments of the bank take their transactions, and a person picks between two', async ({ page }) => {
  await signUp(page);
  const { accountId } = await (
    await uploadBank(
      page.request,
      mbankFile(
        [
          ['2026-02-16', 'SPLATA KREDYTU', '', -2100.5],
          ['2026-03-16', 'SPLATA KREDYTU', '', -2050.25],
          ['2026-03-16', 'Przelew', '', -2050.25],
        ],
        '11 1140 2004 0000 3002 0000 7002',
        'raty.csv',
      ),
    )
  ).json();
  const { id } = await (await page.request.post('/api/loans', { data: { ...LOAN, accountId } })).json();
  const saved = await page.request.put(`/api/loans/${id}/history`, {
    data: {
      installments: [
        { date: '2026-02-16', payment: 2100.5, principal: 300.5, balance: 290000 },
        { date: '2026-03-16', payment: 2050.25, principal: 310, balance: 289690 },
      ],
    },
  });
  expect(saved.status()).toBe(204);
  const { items } = await (await page.request.get(`/api/bank/transactions?account=${accountId}`)).json();
  const first = items.find((t: { amount: number }) => t.amount === -2100.5);
  expect((await (await page.request.get(`/api/loans/payment/${first.id}`)).json()).payment).toMatchObject({
    loanId: id,
    principal: 300.5,
    interest: 1800,
  });

  await page.goto(`/loans/${id}?view=schedule`);
  await expect(page.getByText('połączone z transakcjami: 1 z 2')).toBeVisible();
  await page.getByRole('button', { name: 'To ta rata' }).first().click();
  await expect(page.getByText('połączone z transakcjami: 2 z 2')).toBeVisible();
  await expect(page.getByRole('button', { name: 'To ta rata' })).toHaveCount(0);
});
