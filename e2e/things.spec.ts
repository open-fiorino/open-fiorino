import { type APIRequestContext, expect, test } from '@playwright/test';
import { apiToken, joinHousehold, mcp, setLevel, signUp } from './helpers';

const today = new Date().toLocaleDateString('sv-SE');
const year = Number(today.slice(0, 4));
const LOAN = {
  name: 'Hipoteka',
  amount: 300_000,
  firstDue: `${year - 3}-03-10`,
  months: 360,
  rate: 7,
  kind: 'equal',
};

const json = async (r: APIRequestContext, path: string) => {
  const answer = await r.get(`/api/${path}`);
  expect(answer.ok(), `${path}: ${await answer.text()}`).toBe(true);
  return answer.json();
};

test('who may not see the home learns nothing about it from sums', async ({ browser, page, baseURL }) => {
  await signUp(page);
  const ola = page.request;
  const me = await json(ola, 'auth/me');
  const loan = await (await ola.post('/api/loans', { data: LOAN })).json();
  const home = await (
    await ola.post('/api/things', {
      data: {
        kind: 'home',
        name: 'Mieszkanie Przykład',
        boughtOn: `${year - 3}-02-10`,
        price: 456_789.12,
        owner: me.id,
        loanId: loan.id,
        values: [{ date: `${year - 1}-06-01`, value: 523_456.78 }],
      },
    })
  ).json();
  const viewer = await browser.newPage();
  await signUp(viewer);
  const id = await joinHousehold(viewer, me.householdId, 'importer');
  const r = viewer.request;
  const report = `reports/${year}?day=${today}`;
  const card = `reports/${year}/wealth-card?day=${today}&all=1&amounts=1`;

  // Seen in full, the home counts for both alike.
  const mine = await json(ola, report);
  expect(mine.net.points.at(-1).things).toBeGreaterThan(500_000);
  expect((await json(r, report)).net.points).toEqual(mine.net.points);

  const { client, call } = await mcp(baseURL!, await apiToken(r, 'read'));
  const answers = async () => {
    const all = await json(r, 'account/export');
    return {
      report: (await json(r, report)).net,
      card: await json(r, card),
      loans: await json(r, 'loans'),
      loan: (await json(r, `loans/${loan.id}`)).loan,
      tool: (await call('list_things')).data,
      export: all.tables.things ?? [],
    };
  };
  for (const level of ['hidden', 'balance'] as const) {
    await setLevel(id, 'thing', home.id, level);
    const seen = await answers();
    for (const [i, p] of seen.report.points.entries()) {
      expect(p.things).toBe(0);
      expect(Math.round(p.net * 100)).toBe(
        Math.round((mine.net.points[i].net - mine.net.points[i].things) * 100),
      );
    }
    expect(seen.report.estimate).toBeNull();
    expect(seen.loan.homeValue).toBeNull();
    expect(seen.export).toEqual([]);
    const said = JSON.stringify({ ...seen, loan: null });
    expect(said).not.toMatch(/456789|523456/);
    if (level === 'hidden') expect(said).not.toContain('Mieszkanie Przykład');
    const list = (await json(r, 'things')).things;
    if (level === 'hidden') {
      expect(list).toEqual([]);
      expect((await r.get(`/api/things/${home.id}`)).status()).toBe(404);
    } else {
      expect(list).toEqual([
        expect.objectContaining({ id: home.id, level: 'balance', full: null, canChange: false }),
      ]);
      expect(JSON.stringify(list)).not.toMatch(/456789|523456|"loanId"/);
      expect((await r.get(`/api/things/${home.id}`)).status()).toBe(404);
    }
  }
  await client.close();
});

test('a home joined to a loan lifts net wealth and its chart by the same amount @phone', async ({ page }) => {
  await signUp(page);
  const loan = await (await page.request.post('/api/loans', { data: LOAN })).json();
  const report = `reports/${year}?day=${today}`;
  const before = (await json(page.request, report)).net.points;

  await page.goto(`/loans/${loan.id}?view=terms`);
  await page.getByRole('link', { name: 'Dodaj dom kupiony za ten kredyt' }).click();
  await page.getByLabel('Nazwa').fill('Mieszkanie');
  await page.getByLabel('Dzień zakupu').fill(`${year - 3}-02-10`);
  await page.getByLabel('Cena zakupu').fill('450000');
  await page.getByRole('button', { name: 'Zapisz' }).click();
  await expect(page).toHaveURL(/\/things$/);
  await expect(page.getByText(/szacunek z indeksu Eurostatu/).first()).toBeVisible();

  const after = (await json(page.request, report)).net;
  const [home] = (await json(page.request, 'things')).things;
  expect(after.estimate).toBe(home.estimate);
  for (const [i, p] of after.points.entries())
    expect(Math.round((p.net - before[i].net) * 100)).toBe(Math.round(p.things * 100));
  expect(after.points.at(-1).things).toBe(home.value);

  const written = (x: number, digits: number) =>
    x
      .toLocaleString('pl-PL', {
        minimumFractionDigits: digits,
        maximumFractionDigits: digits,
        useGrouping: 'always',
      })
      .replace('-', '−')
      .replace(/\s/g, '\\s');
  // The large number has grosze, the chart whole zloty.
  const said = (x: number) => new RegExp(`${written(x, 2)}|${written(x, 0)}`);
  await page.goto('/reports');
  const card = page.getByTestId('net-wealth');
  await expect(card.locator('.big')).toHaveText(said(after.points.at(-1).net));
  await expect(card.getByTestId('things-estimate')).toContainText('Eurostatu');
  const chart = card.getByRole('slider', { name: 'Majątek netto na koniec każdego miesiąca' });
  await expect(chart).toHaveAttribute('aria-valuetext', said(after.points.at(-1).net));
  await card.getByText('Wykres bez domu i rzeczy').click();
  await expect(chart).toHaveAttribute('aria-valuetext', said(before.at(-1).net));
  await expect(card.locator('.big')).toHaveText(said(after.points.at(-1).net));
});
