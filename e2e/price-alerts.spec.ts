import { randomUUID } from 'node:crypto';
import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { addDays } from '../apps/api/src/common/dates';
import { joinHousehold, noSidewaysScroll, setLevel, signUp, sql, upload, xtbFile } from './helpers';
import { call } from './home';

const today = new Date().toISOString().slice(0, 10);

interface Alerts {
  currency: string;
  last: { date: string; close: number } | null;
  waits: boolean;
  items: { id: number; price: number; firedOn: string | null; firedClose: number | null }[];
}
interface Due {
  key: string;
  kind: string;
  text: string;
  link: string;
}

/** A share of its own in every test and run, so its prices can be moved without touching the others. */
async function share(page: Page, start: string) {
  const symbol =
    start +
    randomUUID()
      .replace(/[^a-f]/g, '')
      .toUpperCase()
      .slice(0, 6);
  const file = xtbFile([
    ['Stock purchase', `${symbol}.PL`, '2024-01-03T10:00:00', -1000, 'OPEN BUY 10 @ 100'],
  ]);
  expect((await upload(page.request, file)).ok()).toBe(true);
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
  const [row] = await sql<{ id: string }>('SELECT id FROM instruments WHERE symbol = $1', [`${symbol}.PL`]);
  return Number(row!.id);
}
const url = (id: number) => `/api/investments/instruments/${id}/alerts`;
const alerts = (r: APIRequestContext, id: number) => call<Alerts>(r, 'GET', url(id));
const due = async (r: APIRequestContext) =>
  (await call<{ due: Due[] }>(r, 'GET', `/api/reminders?day=${today}`)).due.filter((d) => d.kind === 'price');
/** A close comes, as if the prices had just been fetched again. */
async function close(instrument: number, day: string, value: number) {
  await sql(
    `INSERT INTO prices (instrument_id, date, close) VALUES ($1, $2, $3)
     ON CONFLICT (instrument_id, date) DO UPDATE SET close = excluded.close`,
    [instrument, day, value],
  );
  await sql('UPDATE instruments SET synced_at = clock_timestamp() WHERE id = $1', [instrument]);
}
const made = (id: number, day: string) => sql('UPDATE price_alerts SET made = $2 WHERE id = $1', [id, day]);

test('an alert is added on the share, becomes a reminder with the close and leads back @phone', async ({
  page,
}) => {
  await signUp(page);
  const id = await share(page, 'ALA');
  await page.goto(`/investments/assets/${id}`);
  const card = page.getByTestId('alerts');
  await expect(card).toHaveCount(0);
  await page.getByRole('button', { name: 'Dodaj alert' }).click();
  const dialog = page.getByRole('dialog', { name: 'Dodaj alert' });
  await dialog.getByLabel('Kurs').fill('1');
  await dialog.getByRole('button', { name: 'Dodaj alert' }).click();
  await expect(dialog.getByText('Kurs już tam jest.', { exact: false }).first()).toBeVisible();
  await dialog.getByLabel('Kurs').fill('500');
  await dialog.getByRole('button', { name: 'Dodaj alert' }).click();
  await expect(dialog).toBeHidden();
  await expect(card.getByRole('listitem')).toContainText(/Co najmniej 500,00\szł/);
  await expect(card.getByRole('listitem')).toContainText('czeka');
  await noSidewaysScroll(page);
  expect(await due(page.request)).toEqual([]);

  const [a] = (await alerts(page.request, id)).items;
  await made(a!.id, addDays(today, -2));
  await close(id, today, 512.5);
  await page.goto('/dashboard');
  const row = page.getByTestId('todo').getByRole('listitem').filter({ hasText: /^ALA/ });
  await expect(row).toContainText(/Kurs 512,50\szł, czekasz na co najmniej 500,00\szł/);
  // "Więcej" opens the share and ends the reminder, which has no end of its own.
  await Promise.all([
    page.waitForResponse((r) => r.url().endsWith('/api/reminders/close')),
    row.getByRole('link', { name: /^Więcej: ALA/ }).click(),
  ]);
  await expect(page).toHaveURL(new RegExp(`/investments/assets/${id}$`));
  await expect(card.getByRole('listitem')).toContainText(/zadziałał .* przy kursie 512,50/);
  expect(await due(page.request)).toEqual([]);
  await page.goto('/dashboard');
  await expect(page.getByTestId('todo')).toBeVisible();
  await expect(row).toHaveCount(0);
  await page.goto(`/investments/assets/${id}`);
  await card.getByRole('button', { name: /^Usuń alert: Co najmniej/ }).click();
  await expect(card.getByRole('listitem')).toHaveCount(0);
  expect(await due(page.request)).toEqual([]);
});

test('an alert fires once: closed and crossed again it does not come back', async ({ page }) => {
  await signUp(page);
  const r = page.request;
  const id = await share(page, 'ALB');
  const { id: alert } = await call<{ id: number }>(r, 'POST', url(id), { direction: 'above', price: 500 });
  await made(alert, addDays(today, -5));
  expect(await due(r)).toEqual([]);
  // Fetched late: the close of the day before yesterday comes today.
  await close(id, addDays(today, -2), 500);
  const [d] = await due(r);
  expect(d).toMatchObject({ key: `price:${alert}`, link: `/investments/assets/${id}` });
  expect((await alerts(r, id)).items[0]).toMatchObject({ firedOn: addDays(today, -2), firedClose: 500 });
  // A later correction of the quotes changes nothing any more.
  await close(id, addDays(today, -2), 100);
  await close(id, addDays(today, -1), 900);
  expect(await due(r)).toEqual([d]);

  await call(r, 'PUT', '/api/reminders/kinds', { off: ['price'] });
  expect(await due(r)).toEqual([]);
  await call(r, 'PUT', '/api/reminders/kinds', { off: [] });
  await call(r, 'POST', '/api/reminders/close', { key: d!.key });
  await close(id, today, 100);
  await close(id, today, 950);
  for (const day of [today, addDays(today, 30)])
    expect(
      (await call<{ due: Due[] }>(r, 'GET', `/api/reminders?day=${day}`)).due.filter(
        (x) => x.kind === 'price',
      ),
    ).toEqual([]);
  expect(await (await r.get('/api/account/export')).text()).toContain('price_alerts');
});

test('a share without prices keeps the alert waiting', async ({ page }) => {
  await signUp(page);
  const id = await share(page, 'BRAK');
  await call(page.request, 'POST', url(id), { direction: 'below', price: 5 });
  expect(await alerts(page.request, id)).toMatchObject({ last: null, waits: true });
  await page.goto(`/investments/assets/${id}`);
  await expect(page.getByTestId('alerts')).toContainText('Czeka na notowania');
});

test('an alert is seen and removed by its person alone, and not at all once the share is hidden', async ({
  browser,
  page,
}) => {
  await signUp(page);
  const id = await share(page, 'ALC');
  const { householdId } = await call<{ householdId: number }>(page.request, 'GET', '/api/auth/me');
  const other = await browser.newPage();
  await signUp(other);
  const user = await joinHousehold(other, householdId, 'viewer');
  const mine = await call<{ id: number }>(page.request, 'POST', url(id), { direction: 'above', price: 500 });
  // Somebody who only looks has alerts of their own.
  const theirs = await call<{ id: number }>(other.request, 'POST', url(id), {
    direction: 'above',
    price: 600,
  });
  expect((await alerts(other.request, id)).items.map((a) => a.id)).toEqual([theirs.id]);
  expect((await other.request.delete(`/api/investments/alerts/${mine.id}`)).status()).toBe(404);
  await made(mine.id, addDays(today, -3));
  await made(theirs.id, addDays(today, -3));
  await close(id, today, 700);
  expect((await due(other.request)).map((d) => d.key)).toEqual([`price:${theirs.id}`]);
  expect((await due(page.request)).map((d) => d.key)).toEqual([`price:${mine.id}`]);

  const [a] = await sql<{ id: number }>('SELECT id FROM broker_accounts WHERE household_id = $1', [
    householdId,
  ]);
  for (const level of ['balance', 'hidden'] as const) {
    await setLevel(user, 'broker', a!.id, level);
    expect(await due(other.request)).toEqual([]);
    expect((await other.request.get(url(id))).status()).toBe(404);
  }
  expect((await due(page.request)).length).toBe(1);
});
