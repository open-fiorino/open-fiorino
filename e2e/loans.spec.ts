import { expect, type Page, test } from '@playwright/test';
import { noSidewaysScroll, signUp } from './helpers';

const LOAN = {
  name: 'Mieszkanie',
  bank: 'Bank Przykładowy',
  amount: 300000,
  firstDue: '2024-01-15',
  months: 360,
  rate: 7.2,
  kind: 'equal',
};

async function addLoan(page: Page): Promise<number> {
  const r = await page.request.post('/api/loans', { data: LOAN });
  expect(r.ok()).toBe(true);
  return (await r.json()).id;
}

test('add a loan, read the schedule and record an overpayment @phone', async ({ page }) => {
  await signUp(page);
  await page.goto('/kredyty');
  await page.getByRole('main').getByRole('link', { name: 'Dodaj kredyt' }).first().click();

  await page.getByLabel('Nazwa').fill('Mieszkanie');
  await page.getByLabel('Bank').fill('Bank Przykładowy');
  await page.getByLabel('Kwota kredytu').fill('300000');
  await page.getByLabel('Data pierwszej raty').fill('2024-01-15');
  await page.getByLabel('Liczba rat').fill('360');
  await page.getByLabel('Oprocentowanie').fill('7.2');
  await expect(page.getByText('2 036,36 zł')).toBeVisible();
  await noSidewaysScroll(page);
  await page.getByRole('button', { name: 'Zapisz kredyt' }).click();

  await expect(page.getByRole('heading', { name: 'Mieszkanie' })).toBeVisible();
  await expect(page.getByRole('heading', { name: /Dziś do spłaty/ })).toBeVisible();
  await expect(page.getByText(/raty to odsetki/)).toBeVisible();
  await noSidewaysScroll(page);

  await page.getByRole('button', { name: '2024' }).click();
  await expect(page.getByRole('rowheader', { name: /15 sty 2024/ })).toBeVisible();
  await noSidewaysScroll(page);

  await page.getByRole('button', { name: 'Nadpłata lub zmiana stopy' }).click();
  const dialog = page.getByRole('dialog');
  await dialog.getByLabel('Data').fill('2025-03-01');
  await dialog.getByLabel('Kwota nadpłaty').fill('20000');
  await dialog.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page.getByText(/Nadpłaty skracają kredyt o \d+\srat/)).toBeVisible();
  await expect(page.getByText('Nadpłata, krótszy okres', { exact: true })).toBeVisible();
  await noSidewaysScroll(page);
});

test('the calculator does not change the saved loan @phone', async ({ page }) => {
  await signUp(page);
  const id = await addLoan(page);
  const before = await (await page.request.get(`/api/loans/${id}`)).json();

  await page.goto(`/kredyty/${id}`);
  await page.getByLabel('Kwota nadpłaty').fill('500');
  await page.getByRole('button', { name: 'Co miesiąc' }).click();
  await page.getByRole('button', { name: 'Policz' }).click();
  await expect(page.getByText(/o \d+\srat\S* wcześniej/)).toBeVisible();
  await noSidewaysScroll(page);

  const after = await (await page.request.get(`/api/loans/${id}`)).json();
  expect(after).toEqual(before);
  expect(after.events).toEqual([]);
});

test('a rate change recalculates the installment', async ({ page }) => {
  await signUp(page);
  const id = await addLoan(page);
  const r = await page.request.post(`/api/loans/${id}/events`, {
    data: { type: 'rate', date: '2024-07-01', rate: 9 },
  });
  expect(r.ok()).toBe(true);
  const { schedule } = await (await page.request.get(`/api/loans/${id}`)).json();
  expect(schedule[5]).toMatchObject({ rate: 7.2, payment: 2036.36 });
  expect(schedule[6].rate).toBe(9);
  expect(schedule[6].payment).toBeGreaterThan(2036.36);
  expect(schedule.at(-1).balance).toBe(0);
});

test('a future overpayment is refused with a hint', async ({ page }) => {
  await signUp(page);
  const id = await addLoan(page);
  const r = await page.request.post(`/api/loans/${id}/events`, {
    data: { type: 'overpayment', date: '2099-01-01', amount: 1000, effect: 'shorter' },
  });
  expect(r.status()).toBe(400);
  expect((await r.json()).message).toContain('kalkulatorze');
});

test('an empty form explains what is missing', async ({ page }) => {
  await signUp(page);
  await page.goto('/kredyty/nowy');
  await page.getByRole('button', { name: 'Zapisz kredyt' }).click();
  await expect(page.getByLabel('Nazwa')).toBeFocused();
  await expect(page.getByLabel('Nazwa')).toHaveAccessibleDescription('Uzupełnij to pole');
  await expect(page.getByLabel('Data pierwszej raty')).toHaveAccessibleDescription('Wybierz datę');
  await page.getByLabel('Nazwa').fill('Dom');
  await expect(page.getByText('Uzupełnij to pole')).toHaveCount(3);
});
