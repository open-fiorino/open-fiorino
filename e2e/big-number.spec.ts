import { expect, type Locator, type Page, test } from '@playwright/test';
import { mbankFile, noSidewaysScroll, signUp, upload, uploadBank, xtbFile } from './helpers';

const now = new Date();
/** Day `d` of the month `back` months ago. */
const day = (d: number, back = 0) =>
  new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - back, d)).toISOString().slice(0, 10);

const flat = (text: string) => text.replace(/\s/g, ' ').trim();

/** A share bought for 1 000 zł and sold whole for `sold`. */
const trade = (symbol: string, sold: number, quantity = 10): Parameters<typeof xtbFile>[0] => [
  ['Deposit', null, '2025-01-02T08:00:00', quantity * 100, 'Blik'],
  ['Stock purchase', symbol, '2025-01-02T10:00:00', -quantity * 100, `OPEN BUY ${quantity} @ 100.00`],
  [
    'Stock sell',
    symbol,
    '2025-03-03T10:00:00',
    sold,
    `CLOSE BUY ${quantity} @ ${(sold / quantity).toFixed(5)}`,
  ],
];

const big = (page: Page) => page.locator('ui-big-number').first();

/** One number in the card has `--type-3xl` (40 px); every other number there is smaller. */
async function oneLargeNumber(card: Locator) {
  const sizes = await card.evaluate((el) =>
    [...el.querySelectorAll<HTMLElement>('*')]
      .filter((e) => [...e.childNodes].some((n) => n.nodeType === 3 && /\d/.test(n.textContent ?? '')))
      .filter((e) => e.offsetParent !== null && !e.closest('svg, ui-time-chart, ui-details'))
      .map((e) => parseFloat(getComputedStyle(e).fontSize)),
  );
  expect(sizes.filter((s) => s === 40)).toHaveLength(1);
  expect(Math.max(...sizes.filter((s) => s !== 40))).toBeLessThanOrEqual(18);
}

/** A screen reader meets the label as the heading of the card, then the number, then the change. */
async function readsInOrder(piece: Locator, heading: string, amount: RegExp, change: string) {
  const snapshot = await piece.ariaSnapshot();
  const lines = snapshot.split('\n').map((l) => flat(l.replace(/^\s*- /, '')));
  expect(lines[0]).toBe(`heading "${heading}" [level=2]`);
  expect(lines[1]).toMatch(new RegExp(`^paragraph: ${amount.source}$`));
  expect(lines[2]).toBe(`text: ${change}`);
}

test('Investments open with the result, its percent in a pill and the money it counts from @phone', async ({
  page,
}) => {
  await signUp(page);
  await upload(page.request, xtbFile(trade('ZYSK.PL', 1100)));
  await page.goto('/investments');
  const piece = big(page);
  await expect(piece.getByRole('heading', { name: 'Zysk od początku' })).toBeVisible();
  await expect(piece.locator('.big')).toHaveText(/^\+100\szł$/);
  await expect(piece.locator('ui-pill')).toHaveText('+10,0%');
  await expect(piece.locator('ui-pill')).toHaveClass(/\bok\b/);
  await expect(piece.locator('.note')).toHaveText(/^z 1\s000\szł własnych pieniędzy, od \d+\s\S+\s\d{4}$/);
  await readsInOrder(piece, 'Zysk od początku', /\+100\szł/, '+10,0%');
  await oneLargeNumber(page.locator('app-result-chart ui-card'));
  await noSidewaysScroll(page);

  await page.getByRole('group', { name: 'Okres' }).getByRole('button', { name: '1 mies.' }).click();
  await expect(piece.getByRole('heading')).toHaveText(/^(Zysk|Strata|Wynik) z miesiąca$/);
  await page.getByRole('group', { name: 'Okres' }).getByRole('button', { name: 'Ten rok' }).click();
  await expect(piece.getByRole('heading')).toHaveText(/^(Zysk|Strata|Wynik) w tym roku$/);
  await page.getByRole('group', { name: 'Okres' }).getByRole('button', { name: 'Całość' }).click();
  await expect(piece.getByRole('heading')).toHaveText('Zysk od początku');
});

test('a loss and zero in Investments, also on the screen of one asset', async ({ page }) => {
  await signUp(page);
  await upload(page.request, xtbFile(trade('STRATA.PL', 900)));
  await page.goto('/investments');
  const piece = big(page);
  await expect(piece.getByRole('heading', { name: 'Strata od początku' })).toBeVisible();
  await expect(piece.locator('.big')).toHaveText(/^−100\szł$/);
  await expect(piece.locator('ui-pill')).toHaveText('−10,0%');
  await expect(piece.locator('ui-pill')).toHaveClass(/\berr\b/);

  await upload(
    page.request,
    xtbFile(
      [['Stock purchase', 'TRZYM.PL', '2025-01-02T10:00:00', -1000, 'OPEN BUY 10 @ 100.00']],
      '1000002',
    ),
  );
  const p = await (await page.request.get('/api/investments/portfolio')).json();
  const id = p.holdings.find((h: { symbol: string }) => h.symbol.startsWith('TRZYM')).instrumentId;
  await page.goto(`/investments/assets/${id}`);
  await page.getByRole('group', { name: 'Wykres' }).getByRole('button', { name: 'Twój wynik' }).click();
  await expect(piece.getByRole('heading')).toHaveText(/^(Zysk|Strata|Wynik) od początku$/);
  const word = flat(await piece.getByRole('heading').innerText()).split(' ')[0];
  const look = { Zysk: [/^\+/, 'ok'], Strata: [/^−/, 'err'], Wynik: [/^0\s/, 'neutral'] } as const;
  const [sign, kind] = look[word as keyof typeof look];
  await expect(piece.locator('.big')).toHaveText(sign);
  await expect(piece.locator('ui-pill')).toHaveClass(new RegExp(`\\b${kind}\\b`));
  await oneLargeNumber(page.locator('app-result-chart ui-card'));

  await signUp(page);
  await upload(page.request, xtbFile(trade('ZERO.PL', 1000)));
  await page.goto('/investments');
  await expect(piece.getByRole('heading', { name: 'Wynik od początku' })).toBeVisible();
  await expect(piece.locator('.big')).toHaveText(/^0\szł$/);
  await expect(piece.locator('ui-pill')).toHaveText('0,0%');
  await expect(piece.locator('ui-pill')).toHaveClass(/\bneutral\b/);
});

test('the label says a range picked on the chart, the result after inflation and another currency', async ({
  page,
}) => {
  await signUp(page);
  await upload(page.request, xtbFile(trade('ZYSK.PL', 1100)));
  await expect
    .poll(async () => {
      const p = await (await page.request.get('/api/investments/portfolio')).json();
      return !p.syncing && p.inflation !== null;
    })
    .toBe(true);
  const piece = big(page);
  await page.goto('/investments?from=2025-01-01&to=2025-02-01');
  await expect(piece.getByRole('heading')).toHaveText(/w wybranym okresie$/);
  await expect(piece.locator('.note')).toContainText(/ do \d+\s\S+\s2025$/);

  await page.goto('/investments');
  await page.getByRole('button', { name: 'Opcje wykresu' }).click();
  await page.getByRole('checkbox', { name: 'Po inflacji' }).check();
  await expect(piece.getByRole('heading')).toHaveText(/^(Zysk|Strata|Wynik) od początku po inflacji$/);
  await page.getByRole('checkbox', { name: 'Po inflacji' }).uncheck();

  await page.getByRole('button', { name: 'USD', exact: true }).click();
  await expect(piece.getByRole('heading', { name: 'Zysk od początku' })).toBeVisible();
  await expect(piece.locator('.big')).toHaveText(/^\+[\d\s,]+\s?(USD|\$)$|^\+\$[\d\s,.]+$/);
});

test('Budget shows the spending once, the usual amount and the difference to the month before @phone', async ({
  page,
}) => {
  await signUp(page);
  await uploadBank(
    page.request,
    mbankFile([
      [day(1, 2), 'BIEDRONKA 11', '', -300],
      [day(1, 1), 'BIEDRONKA 1234', '', -100],
      [day(1), 'BIEDRONKA 1234', '', -260],
      [day(1), 'Wynagrodzenie', 'Firma Przykład', 1200],
    ]),
  );
  await page.goto('/budget');
  const piece = big(page);
  await expect(piece.getByRole('heading', { name: /^Wydane w/ })).toBeVisible();
  await expect(piece.locator('.big')).toHaveText(/^260\szł$/);
  await expect(piece.locator('ui-pill')).toHaveText(/^160\szł więcej niż we? \S+ o tej porze$/);
  await expect(piece.locator('ui-pill')).toHaveClass(/\berr\b/);
  await expect(piece.locator('.note')).toHaveText(/^zwykle 200\szł$/);
  const card = page.locator('ui-card').first();
  await expect(card.locator('ui-stat', { hasText: 'Wydatki' })).toHaveCount(0);
  await expect(card.getByText(/^260\szł$|^260,00\szł$/)).toHaveCount(1);
  await oneLargeNumber(card);
  await noSidewaysScroll(page);
});

test('Budget without a month before has no pill', async ({ page }) => {
  await signUp(page);
  await uploadBank(page.request, mbankFile([[day(1), 'BIEDRONKA 1234', '', -260]]));
  await page.goto('/budget');
  const piece = big(page);
  await expect(piece.locator('.big')).toHaveText(/^260\szł$/);
  await expect(piece.locator('ui-pill')).toHaveCount(0);
});

test('a loan opens with what is left to pay, the share paid and the end; a paid-off one keeps its picture @phone', async ({
  page,
}) => {
  await signUp(page);
  const add = async (data: object) => (await (await page.request.post('/api/loans', { data })).json()).id;
  const active = await add({
    name: 'Mieszkanie',
    bank: 'Bank Przykładowy',
    amount: 300000,
    firstDue: '2024-01-15',
    months: 360,
    rate: 7.2,
    kind: 'equal',
  });
  await page.goto(`/loans/${active}`);
  const piece = big(page);
  await expect(piece.getByRole('heading', { name: 'Dziś do spłaty' })).toBeVisible();
  await expect(piece.locator('.big')).toHaveText(/^[\d\s]+,\d\d\szł$/);
  await expect(piece.locator('ui-pill')).toHaveText(/^\d+% spłacone$/);
  await expect(piece.locator('ui-pill')).toHaveClass(/\bneutral\b/);
  await expect(piece.locator('.note')).toHaveText(/^koniec \S+\s2053$/);
  await readsInOrder(
    piece,
    'Dziś do spłaty',
    /[\d\s]+,\d\d\szł/,
    flat((await piece.locator('ui-pill').textContent())!),
  );
  await oneLargeNumber(page.locator('ui-card').first());
  await noSidewaysScroll(page);

  const paid = await add({
    name: 'Samochód',
    bank: 'Bank Przykładowy',
    amount: 12000,
    firstDue: '2020-01-15',
    months: 12,
    rate: 5,
    kind: 'equal',
  });
  await page.goto(`/loans/${paid}`);
  await expect(page.getByRole('heading', { name: 'Kredyt spłacony' })).toBeVisible();
  await expect(page.getByText(/^Ostatnia rata \d+\s\S+\s2020$/)).toBeVisible();
  await expect(page.locator('ui-scene')).toBeVisible();
  await expect(page.locator('ui-big-number')).toHaveCount(0);
});

test('the dashboard says what is left to spend with the same piece', async ({ page }) => {
  await signUp(page);
  await uploadBank(page.request, mbankFile([[day(1), 'BIEDRONKA 1234', '', -260]]));
  await page.goto('/dashboard');
  const piece = page.getByTestId('budget').locator('ui-big-number');
  await expect(piece.getByRole('heading', { name: /^Wydane w/ })).toBeVisible();
  await expect(piece.locator('.big')).toHaveText(/^260\szł$/);
  expect(await piece.locator('.big').evaluate((e) => getComputedStyle(e).fontSize)).toBe('40px');
});

for (const width of [390, 320])
  test(`a long amount stays whole at ${width} px, also with text twice as large`, async ({ page }) => {
    await page.setViewportSize({ width, height: 800 });
    await signUp(page);
    const id = (
      await (
        await page.request.post('/api/loans', {
          data: {
            name: 'Dom',
            bank: 'Bank Przykładowy',
            amount: 2000000,
            firstDue: '2024-01-15',
            months: 360,
            rate: 7.2,
            kind: 'equal',
          },
        })
      ).json()
    ).id;
    await upload(page.request, xtbFile(trade('DUZO.PL', 1334567.89, 1000)));
    await page.route(`**/api/loans/${id}`, async (route) => {
      const r = await route.fetch();
      const body = await r.json();
      body.status.balance = 1234567.89;
      await route.fulfill({ response: r, json: body });
    });
    for (const [url, amount] of [
      [`/loans/${id}`, /^1\s234\s567,89\szł$/],
      ['/investments', /^\+1\s234\s568\szł$/],
    ] as const) {
      await page.goto(url);
      for (const large of [false, true]) {
        if (large) await page.addStyleTag({ content: 'html { font-size: 200% }' });
        const number = big(page).locator('.big');
        await expect(number).toHaveText(amount);
        const box = await number.evaluate((e) => {
          const r = e.getBoundingClientRect();
          const card = e.closest('ui-card')!.getBoundingClientRect();
          return {
            wraps: r.height > parseFloat(getComputedStyle(e).fontSize) * 1.5,
            right: r.right,
            end: card.right,
          };
        });
        expect(box.wraps).toBe(false);
        expect(box.right).toBeLessThanOrEqual(box.end);
        expect(await number.evaluate((e) => e.scrollWidth <= e.clientWidth)).toBe(true);
        await noSidewaysScroll(page);
      }
    }
  });
