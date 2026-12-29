import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { addDays, shiftMonth } from '../apps/api/src/common/dates';
import { mbankFile, signUp, uploadBank } from './helpers';

const today = new Date().toISOString().slice(0, 10);
const last = shiftMonth(today.slice(0, 7), -1);
const before = shiftMonth(last, -1);
const number = (n: number) => `11 1140 2004 0000 3002 0000 000${n}`;
/** 3000 zł spent the month before last, 2400 zł last month, and a purchase today: 4580 zł left. */
const EVERYDAY = mbankFile(
  [
    [today, 'Gazeta', 'Kiosk Ola', -20, 4580],
    [`${last}-15`, 'Zakupy', 'Sklep Pod Lipami', -1200, 4600],
    [`${last}-05`, 'Zakupy', 'Market Zielony', -1200, 5800],
    [`${before}-15`, 'Zakupy', 'Sklep Na Rogu', -1500, 7000],
    [`${before}-05`, 'Zakupy', 'Targ Ola', -1500, 8500],
  ],
  number(1),
  'codzienne.csv',
);
/** Interest in both months and today, so the statement is fresh, and 1250 zł now. */
const SAVINGS = mbankFile(
  [
    [today, 'Odsetki', 'Bank Przykład', 10, 1250],
    [`${last}-10`, 'Odsetki', 'Bank Przykład', 100, 1240],
    [`${before}-10`, 'Odsetki', 'Bank Przykład', 100, 1140],
  ],
  number(2),
  'oszczednosci.csv',
);

const plain = (text: string | null) => (text ?? '').replace(/\s/g, '');
/** `5 830,00 zł` or `5 830 zł` as whole zloty. */
const zloty = (text: string | null) =>
  Math.round(
    Number(
      plain(text)
        .replace(/[^\d,−-]/g, '')
        .replace('−', '-')
        .replace(',', '.'),
    ),
  );
async function method(r: APIRequestContext, data: { budget?: string; bills?: boolean }) {
  const answer = await r.put('/api/savings', { data });
  expect(answer.ok(), await answer.text()).toBe(true);
}
const summary = async (r: APIRequestContext) => (await r.get(`/api/dashboard?day=${today}`)).json();
const kinds = async (r: APIRequestContext) =>
  ((await (await r.get(`/api/reminders?day=${today}`)).json()).due as { kind: string }[]).map((x) => x.kind);

async function home(page: Page) {
  await signUp(page);
  for (const file of [EVERYDAY, SAVINGS]) expect((await uploadBank(page.request, file)).ok()).toBe(true);
}

test('without a budget the dashboard opens with the accounts, the same as on "Konta"', async ({ page }) => {
  await home(page);
  await method(page.request, { budget: 'none' });
  await page.goto('/dashboard');
  const card = page.getByTestId('budget');
  await expect(card.getByRole('heading', { name: 'Na kontach' })).toBeVisible();
  const sum = card.getByTestId('accounts-sum').locator('.big');
  await expect(sum).toHaveText(/5\s830\szł/);
  await expect(card.getByRole('link', { name: /Wszystkie/ })).toHaveCount(0);
  await expect(page.getByText(/5\s830(,00)?\szł/)).toHaveCount(1);
  await expect(page.getByTestId('changes').getByTestId('accounts')).toHaveCount(0);
  await expect(card).not.toContainText('Do wydania');

  const rows = card.getByRole('listitem');
  await expect(rows).toHaveCount(2);
  const shown = await Promise.all(
    (await rows.all()).map(async (row) => ({
      name: await row.getByRole('link').textContent(),
      link: await row.getByRole('link').getAttribute('href'),
      balance: plain(await row.locator('.num').textContent()),
    })),
  );
  const ids = (await (await page.request.get('/api/bank/accounts')).json()) as { id: number; name: string }[];
  for (const s of shown) {
    const id = ids.find((a) => a.name === s.name)!.id;
    expect(s.link).toBe(`/accounts/${id}`);
  }

  await page.goto('/accounts');
  await expect(page.getByTestId('total')).toBeVisible();
  expect(zloty(await page.getByTestId('total').textContent())).toBe(5830);
  for (const s of shown) {
    const row = page.getByRole('row').filter({ has: page.getByRole('link', { name: s.name!, exact: true }) });
    expect(plain(await row.locator('td.key').textContent())).toBe(s.balance);
  }

  const d = await summary(page.request);
  const listed = ((await (await page.request.get('/api/bank/accounts')).json()) as { pln: number }[]).reduce(
    (x, a) => x + a.pln,
    0,
  );
  expect(d.accounts.balance).toBeCloseTo(listed, 2);
  expect(d.accounts.items.map((a: { id: number }) => a.id).sort()).toEqual(ids.map((a) => a.id).sort());
});

test('without a budget five accounts show, then "Wszystkie"', async ({ page }) => {
  await signUp(page);
  for (const n of [1, 2, 3, 4, 5, 6])
    expect(
      (
        await uploadBank(
          page.request,
          mbankFile([[today, 'Wpłata', 'Ola', 100, 100 * n]], number(n), `${n}.csv`),
        )
      ).ok(),
    ).toBe(true);
  await method(page.request, { budget: 'none' });
  await page.goto('/dashboard');
  const card = page.getByTestId('budget');
  await expect(card.getByRole('listitem')).toHaveCount(5);
  await card.getByRole('link', { name: 'Wszystkie' }).click();
  await expect(page).toHaveURL(/\/accounts$/);
});

test('with envelopes the main card still says what is left to spend', async ({ page }) => {
  await home(page);
  await page.goto('/dashboard');
  await expect(page.getByTestId('budget')).not.toContainText('Na kontach');
  await expect(page.getByTestId('changes').getByTestId('accounts')).toBeVisible();
});

test('without a budget nothing asks for categories, envelopes or less spending; payments only when on', async ({
  page,
}) => {
  await home(page);
  const r = page.request;
  expect(
    (
      await r.post('/api/bills', {
        data: { name: 'Prąd', amount: 186.4, cycle: 'monthly', anchor: addDays(today, 2), accountId: null },
      })
    ).ok(),
  ).toBe(true);
  expect((await r.post('/api/reminders', { data: { title: 'Własne', day: today } })).ok()).toBe(true);

  const withEnvelopes = await summary(r);
  expect(withEnvelopes.todo.uncategorized).toBeGreaterThan(0);
  expect(withEnvelopes.ahead.next.map((p: { name: string }) => p.name)).toContain('Prąd');
  expect((await (await r.get(`/api/dashboard/lower?day=${today}`)).json()).lower).toMatchObject({
    less: 600,
  });
  expect(await kinds(r)).toEqual(expect.arrayContaining(['own', 'payment']));

  await method(r, { budget: 'none' });
  const none = await summary(r);
  expect(none.methods.addOns.bills).toBe(false);
  expect(none.todo).toMatchObject({ uncategorized: 0, noEnvelope: 0 });
  expect(none.ahead.next).toEqual([]);
  expect(await (await r.get(`/api/dashboard/lower?day=${today}`)).json()).toEqual({ lower: null });
  const off = await kinds(r);
  expect(off).toContain('own');
  expect(off).not.toContain('payment');
  expect(off).not.toContain('envelope');

  await page.goto('/dashboard');
  const todo = page.getByTestId('todo');
  await expect(todo.getByText('Własne')).toBeVisible();
  await expect(
    todo.getByText(/bez kategorii|kopert|czeka na podział|Rozdzielone za dużo|Ustal, ile chcesz wydawać/),
  ).toHaveCount(0);
  await expect(todo.getByText('Prąd')).toHaveCount(0);
  await expect(page.locator('[data-testid="good"][data-kind="spending"]')).toHaveCount(0);
  await expect(page.getByTestId('ahead')).toHaveCount(0);

  await method(r, { bills: true });
  const on = await summary(r);
  expect(on.methods.addOns.bills).toBe(true);
  expect(on.ahead.next.map((p: { name: string }) => p.name)).toContain('Prąd');
  expect(on.todo).toMatchObject({ uncategorized: 0, noEnvelope: 0 });
  expect(await kinds(r)).toEqual(expect.arrayContaining(['own', 'payment']));
  await page.reload();
  await expect(page.getByTestId('todo').getByText('Prąd')).toBeVisible();
  await expect(page.getByTestId('ahead')).toBeVisible();
});

test('without a budget and payments the coming card holds loan installments alone @phone', async ({
  page,
}) => {
  await home(page);
  const r = page.request;
  expect(
    (
      await r.post('/api/bills', {
        data: { name: 'Prąd', amount: 186.4, cycle: 'monthly', anchor: addDays(today, 2), accountId: null },
      })
    ).ok(),
  ).toBe(true);
  const loan = await r.post('/api/loans', {
    data: {
      name: 'Dom Oli',
      amount: 98_765,
      firstDue: addDays(today, 5),
      months: 120,
      rate: 5,
      kind: 'equal',
    },
  });
  expect(loan.ok(), await loan.text()).toBe(true);
  const loanId = ((await (await r.get('/api/loans')).json()) as { id: number; name: string }[]).find(
    (l) => l.name === 'Dom Oli',
  )!.id;

  await page.goto('/dashboard');
  const card = page.getByTestId('ahead');
  await expect(card.getByRole('link', { name: /Prąd/ })).toHaveAttribute('href', '/bills');
  await expect(card.getByRole('link', { name: /Dom Oli/ })).toHaveAttribute('href', '/bills');

  await method(r, { budget: 'none' });
  await page.reload();
  await expect(card.getByRole('link', { name: /Dom Oli/ })).toHaveAttribute('href', `/loans/${loanId}`);
  await expect(card.getByText('Prąd')).toHaveCount(0);
  await expect(card.locator('a[href="/bills"]')).toHaveCount(0);
  const d = await summary(r);
  expect(d.ahead.income).toBeNull();
  const shown = (d.ahead.next as { loanId: number | null }[]).every((p) => p.loanId === loanId);
  expect(shown).toBe(true);

  await card.getByRole('link', { name: /Dom Oli/ }).click();
  await expect(page).toHaveURL(new RegExp(`/loans/${loanId}$`));

  expect((await r.patch('/api/layout/features', { data: { loans: false } })).ok()).toBe(true);
  await page.goto('/dashboard');
  await expect(page.getByTestId('todo')).toBeVisible();
  await expect(page.getByTestId('ahead')).toHaveCount(0);

  await method(r, { bills: true });
  await page.reload();
  await expect(page.getByTestId('ahead').getByRole('link', { name: /Prąd/ })).toHaveAttribute(
    'href',
    '/bills',
  );
});

test('without a budget, payments and a loan there is no coming card', async ({ page }) => {
  await home(page);
  await method(page.request, { budget: 'none' });
  await page.goto('/dashboard');
  await expect(page.getByTestId('todo')).toBeVisible();
  await expect(page.getByTestId('ahead')).toHaveCount(0);
});
