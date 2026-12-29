import { expect, type Page } from '@playwright/test';
import {
  joinHousehold,
  mbankFile,
  noSidewaysScroll,
  setLevel,
  signUp,
  upload,
  uploadBank,
  xtbFile,
} from './helpers';
import { onDay } from './on-day';

/** Early in a year the change of the year is still nothing, so the story is told on a day in December. */
const today = '2026-12-20';
const test = onDay(today);
const thisYear = Number(today.slice(0, 4));
const last = thisYear - 1;
const pad = (n: number) => String(n).padStart(2, '0');
const cents = (x: number) => Math.round(x * 100);
const nb = (s: string) => s.replace(/\s+/g, ' ');
const said = (x: number) =>
  nb(x.toLocaleString('pl-PL', { maximumFractionDigits: 0, useGrouping: 'always' }));
const SHARE = 'Udostępnij zmianę majątku netto';

/** An invented salary and shopping every month since the end of the year before last. */
function statement() {
  const rows: [string, string, string, number][] = [
    [`${last - 1}-12-10`, 'Wynagrodzenie', 'Firma Przykład', 9000],
  ];
  for (const year of [last, thisYear])
    for (let m = 1; m <= 12; m++) {
      const at = (d: number) => `${year}-${pad(m)}-${pad(d)}`;
      rows.push([at(10), 'Wynagrodzenie', 'Firma Przykład', 10000], [at(12), 'BIEDRONKA 1234', '', -3000]);
    }
  return mbankFile(rows.filter(([d]) => d <= today).reverse());
}

/** A bank account with `balance` today, a few shares and, with `loan`, a mortgage of that amount. */
async function seed(page: Page, { balance, loan }: { balance: number; loan?: number }) {
  await signUp(page);
  const imp = await (await uploadBank(page.request, statement())).json();
  await page.request.patch(`/api/bank/accounts/${imp.accountId}`, { data: { balance, balanceDate: today } });
  const xtb = xtbFile([
    ['Deposit', null, `${last}-01-05T08:00:00`, 20000, 'Blik'],
    ['Stock purchase', 'AAA.PL', `${last}-01-05T10:00:00`, -10000, 'OPEN BUY 100 @ 100.00'],
  ]);
  const broker = await (await upload(page.request, xtb)).json();
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
  let loanId = 0;
  if (loan) {
    const answer = await page.request.post('/api/loans', {
      data: {
        name: 'Hipoteka',
        bank: 'Bank Przykład',
        amount: loan,
        firstDue: `${last - 2}-03-10`,
        months: 360,
        rate: 7,
        kind: 'equal',
      },
    });
    expect(answer.ok()).toBe(true);
    loanId = (await answer.json()).id;
  }
  return { bankId: imp.accountId as number, brokerId: broker.accountId as number, loanId };
}

const report = async (page: Page) => (await page.request.get(`/api/reports/${thisYear}?day=${today}`)).json();
const card = async (page: Page, query = '') =>
  (await page.request.get(`/api/reports/${thisYear}/wealth-card?day=${today}${query}`)).json();

test('the net wealth card shows the change Reports show, in percent unless amounts are on @phone', async ({
  page,
}) => {
  await seed(page, { balance: 150000, loan: 30000 });
  const r = await report(page);
  expect(r.net.shareable).toBe(true);
  const first = r.net.points.find((p: { net: number | null }) => p.net !== null);
  const now = r.net.points.at(-1);
  const change = (cents(now.net) - cents(first.net)) / 100;

  const plain = await card(page);
  expect(plain).toMatchObject({ covers: 'own', more: false, kind: 'net', loans: true, amounts: null });
  expect(plain.change).toBeCloseTo(change / first.net, 5);
  expect(plain.perHundred).toBeCloseTo((now.debt / now.total) * 100, 2);
  expect(JSON.stringify({ ...plain, year: 0, start: 0, end: 0 })).not.toMatch(
    new RegExp(`${Math.round(now.total)}|${Math.round(now.debt)}|${Math.round(change)}`),
  );
  const amounts = (await card(page, '&amounts=1')).amounts;
  expect(amounts).toMatchObject({ change, total: now.total, debt: now.debt, base: first.net });

  await page.goto('/reports');
  const net = page.getByTestId('net-wealth');
  await expect(net.locator('.big')).toBeVisible();
  await noSidewaysScroll(page);
  await net.getByRole('button', { name: SHARE }).click();
  const dialog = page.getByRole('dialog', { name: 'Udostępnij: mój majątek netto' });
  const picture = dialog.getByRole('img');
  await expect(picture).toHaveAttribute(
    'aria-label',
    /^Mój majątek netto\. Zmiana w tym roku: [+−]\d+,\d%, oszczędności i inwestycje minus kredyty\.$/,
  );
  await dialog.getByRole('button', { name: 'Kwoty' }).click();
  await expect(dialog.getByText('Kwoty zobaczy każdy, kto zobaczy post.')).toBeVisible();
  await expect
    .poll(async () => nb((await picture.getAttribute('aria-label'))!))
    .toContain(`Zmiana w tym roku: ${change > 0 ? '+' : '−'}${said(Math.abs(change))} zł`);
  await expect(dialog.getByRole('button', { name: 'Udostępnij', exact: true })).toBeEnabled();
});

test('below zero the card shows the loans gone; without either nothing is offered', async ({ browser }) => {
  const owner = await browser.newPage();
  await seed(owner, { balance: 52000, loan: 300000 });
  const r = await report(owner);
  const first = r.net.points.find((p: { net: number | null }) => p.net !== null);
  expect(first.net).toBeLessThan(0);
  const loan = await card(owner, '&amounts=1');
  expect(loan).toMatchObject({ kind: 'loan', loans: true });
  expect(loan.amounts.change).toBe((cents(first.debt) - cents(r.net.points.at(-1).debt)) / 100);
  await owner.goto('/reports');
  await owner.getByTestId('net-wealth').getByRole('button', { name: SHARE }).click();
  await expect(owner.getByRole('dialog').getByRole('img')).toHaveAttribute(
    'aria-label',
    /^Mój majątek netto\. Ubyło kredytu w tym roku: \d+,\d%, z tego, co było do spłaty na początku\.$/,
  );

  const none = await browser.newPage();
  await seed(none, { balance: 1000 });
  const empty = await report(none);
  expect(empty.net.points.find((p: { net: number | null }) => p.net !== null).net).toBeLessThanOrEqual(0);
  expect(empty.net.shareable).toBe(false);
  expect(await card(none)).toMatchObject({ kind: null, months: [] });
  await none.goto('/reports');
  await expect(none.getByText('Oszczędności i inwestycje').first()).toBeVisible();
  await expect(none.getByRole('button', { name: SHARE })).toHaveCount(0);
  await owner.close();
  await none.close();
});

test('a loan or account seen as a balance or hidden adds nothing to the card', async ({ browser, page }) => {
  const { bankId, brokerId, loanId } = await seed(page, { balance: 150000, loan: 30000 });
  const { householdId } = await (await page.request.get('/api/auth/me')).json();
  const other = await browser.newPage();
  await signUp(other);
  const id = await joinHousehold(other, householdId, 'viewer');

  const full = await card(other, '&all=1&amounts=1');
  expect(full).toMatchObject({ covers: 'all', kind: 'net', loans: true });
  expect(full.amounts).toEqual((await card(page, '&amounts=1')).amounts);
  expect(await card(other, '&amounts=1')).toMatchObject({ covers: 'shared', more: true, kind: null });

  for (const level of ['balance', 'hidden'] as const) {
    await setLevel(id, 'loan', loanId, level);
    const r = await report(other);
    const c = await card(other, '&all=1&amounts=1');
    const first = r.net.points.find((p: { net: number | null }) => p.net !== null);
    expect(c).toMatchObject({ kind: 'net', loans: false, perHundred: null });
    expect(c.amounts).toMatchObject({
      debt: 0,
      change: (cents(r.net.points.at(-1).net) - cents(first.net)) / 100,
    });
  }
  for (const level of ['balance', 'hidden'] as const) {
    await setLevel(id, 'bank', bankId, level);
    await setLevel(id, 'broker', brokerId, level);
    expect(await card(other, '&all=1&amounts=1')).toMatchObject({
      more: false,
      kind: null,
      months: [],
      invested: null,
      amounts: null,
    });
    expect((await report(other)).net.shareable).toBe(false);
  }
  await other.goto('/reports');
  await expect(other.getByRole('heading', { name: 'Raporty' })).toBeVisible();
  await expect(other.getByRole('button', { name: SHARE })).toHaveCount(0);
  await other.close();
});
