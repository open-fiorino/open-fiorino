import AxeBuilder from '@axe-core/playwright';
import { type APIRequestContext, expect, type Page, test } from '@playwright/test';
import { joinHousehold, mbankFile, noSidewaysScroll, signUp, startEnvelopes, uploadBank } from './helpers';

const NOW = new Date().toISOString().slice(0, 7);
type Rows = Parameters<typeof mbankFile>[0];

const get = async (r: APIRequestContext, path: string) => {
  const answer = await r.get(`/api/${path}`);
  expect(answer.ok(), path).toBe(true);
  return answer.json();
};
const post = async (r: APIRequestContext, path: string, data: object) => {
  const answer = await r.post(`/api/${path}`, { data });
  expect(answer.ok(), await answer.text()).toBe(true);
  return answer.status() === 204 ? null : answer.json();
};
let files = 0;
const upload = async (r: APIRequestContext, rows: Rows) =>
  expect((await uploadBank(r, mbankFile(rows, undefined, `w${++files}.csv`))).ok()).toBe(true);
/** The category of every transaction by its words. */
const where = async (r: APIRequestContext) => {
  const { items } = await get(r, 'bank/transactions?pageSize=100');
  return Object.fromEntries(
    items.map((t: { description: string; category: string | null }) => [t.description, t.category]),
  );
};
const envelope = (r: APIRequestContext, name: string) =>
  post(r, 'envelopes', { month: NOW, name, amount: 300 }).then((e) => e.id as number);
const kindOf = async (r: APIRequestContext, kind: string) =>
  (await get(r, 'envelopes/kinds')).find((k: { kind: string }) => k.kind === kind);
const send = (r: APIRequestContext, kind: string, to: number | 'fixed' | null) =>
  post(r, 'envelopes/kinds', { kind, to });

async function home(page: Page) {
  await signUp(page);
  await upload(page.request, [
    [`${NOW}-01`, 'ZARA 12', '', -100],
    [`${NOW}-01`, 'RESERVED 7', '', -50],
    [`${NOW}-01`, 'BIEDRONKA 1', '', -30],
  ]);
  await startEnvelopes(page.request, NOW);
}

test('a kind goes to an own envelope, its past purchases after a yes, and that can be undone @phone', async ({
  page,
}) => {
  await home(page);
  const r = page.request;
  // One chosen by hand stays where it is.
  const { items } = await get(r, 'bank/transactions?q=reserved');
  const food = (await get(r, 'bank/categories')).find((c: { name: string }) => c.name === 'Jedzenie').id;
  await r.patch(`/api/bank/transactions/${items[0].id}`, { data: { categoryId: food } });

  await page.goto('/envelopes');
  await page.getByRole('button', { name: 'Nowa koperta' }).click();
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('button', { name: 'Odzież' })).toHaveCount(0);
  await dialog.getByLabel('Nazwa').fill('Ubrania');
  const fits = dialog.getByRole('button', { name: 'Odzież' });
  await expect(fits).toHaveAttribute('aria-pressed', 'false');
  await dialog.getByRole('button', { name: 'Dodaj', exact: true }).click();
  // Not chosen, so nothing goes there.
  await expect(page.getByRole('button', { name: /^Ubrania / })).toBeVisible();
  expect(await kindOf(r, 'clothes')).toMatchObject({ place: 'Zakupy', fixed: false });

  await page.getByRole('button', { name: /^Ubrania / }).click();
  await dialog.getByRole('button', { name: 'Zmień' }).click();
  await expect(dialog.getByText('Pasują do tej nazwy:')).toBeVisible();
  await dialog.getByRole('button', { name: 'Odzież' }).focus();
  await page.keyboard.press('Enter');
  await expect(dialog.getByText('„Odzież” trafia teraz tutaj, wcześniej do: Zakupy.')).toBeVisible();
  await expect(dialog.getByText(/^1\szakup z wcześniej jest gdzie indziej/)).toBeVisible();
  expect((await where(r))['ZARA 12']).toBe('Zakupy');
  await noSidewaysScroll(page);
  const { violations } = await new AxeBuilder({ page }).include('dialog[open]').analyze();
  expect(violations.map((v) => v.id)).toEqual([]);

  await dialog.getByRole('button', { name: 'Przenieś też wcześniejsze' }).click();
  await expect(dialog.getByText(/^Przeniesione: 1\szakup\.$/)).toBeVisible();
  expect(await where(r)).toMatchObject({ 'ZARA 12': 'Ubrania', 'RESERVED 7': 'Jedzenie' });
  await dialog.getByRole('button', { name: 'Cofnij' }).click();
  await expect(dialog.getByText('Wcześniejsze zakupy wróciły na swoje miejsce.')).toBeVisible();
  expect((await where(r))['ZARA 12']).toBe('Zakupy');

  // New ones go to it, and the envelope from before no longer has the kind.
  await upload(r, [
    [`${NOW}-02`, 'ANSWEAR.COM', '', -70],
    [`${NOW}-02`, 'ZARA 13', '', -10],
  ]);
  expect(await where(r)).toMatchObject({ 'ANSWEAR.COM': 'Ubrania', 'ZARA 13': 'Ubrania' });
  await page.goto('/envelopes');
  await page.getByRole('button', { name: /^Zakupy / }).click();
  await dialog.getByRole('button', { name: 'Zmień' }).click();
  const kinds = dialog.getByRole('list', { name: 'Rodzaje sklepów' });
  await expect(kinds).toContainText('Elektronika');
  await expect(kinds).not.toContainText('Odzież');
  // Back by the list, which says where each kind is.
  await dialog.getByLabel('Dodaj rodzaj sklepów').selectOption({ label: 'Odzież (Ubrania)' });
  await expect(kinds).toContainText('Odzież');
  await kinds.getByRole('button', { name: 'Usuń: Odzież' }).click();
  await expect(kinds).not.toContainText('Odzież');
  await expect(dialog.getByText(/nowe zakupy trafią do „Bez koperty”/)).toBeVisible();
  await upload(r, [[`${NOW}-02`, 'MOHITO 5', '', -20]]);
  expect((await where(r))['MOHITO 5']).toBeNull();
});

test('a word of the home and a choice for the shop win over the kind', async ({ page }) => {
  await home(page);
  const r = page.request;
  const clothes = await envelope(r, 'Ubrania');
  const gifts = await envelope(r, 'Upominki');
  await send(r, 'clothes', clothes);
  await post(r, `envelopes/${gifts}/shops`, { word: 'mohito' });
  const { items } = await get(r, 'bank/transactions?q=reserved');
  const id = (await get(r, 'bank/categories')).find((c: { name: string }) => c.name === 'Upominki').id;
  await r.patch(`/api/bank/transactions/${items[0].id}`, { data: { categoryId: id } });
  await upload(r, [
    [`${NOW}-02`, 'MOHITO 5', '', -20],
    [`${NOW}-02`, 'RESERVED 7', '', -21],
    [`${NOW}-02`, 'ZARA 13', '', -22],
  ]);
  expect(await where(r)).toMatchObject({
    'MOHITO 5': 'Upominki',
    'RESERVED 7': 'Upominki',
    'ZARA 13': 'Ubrania',
  });
});

test('taxes and contributions are known by the fixed part of the account, and only when paid', async ({
  page,
}) => {
  await signUp(page);
  const r = page.request;
  // Invented ends: they belong to nobody.
  const tax = `12 1010 0071 2221 ${'0000 '.repeat(3)}`.trim();
  const zus = '34600000020260' + '1'.repeat(12);
  await upload(r, [
    [`${NOW}-01`, 'Przelew A', 'Odbiorca', -500, undefined, tax],
    [`${NOW}-01`, 'Przelew B', 'Odbiorca', -400, undefined, zus],
    [`${NOW}-01`, 'Zwrot', 'Nadawca', 300, undefined, tax],
    [`${NOW}-01`, 'Opis 10100071222', 'Ktoś', -10, undefined, `11${'9'.repeat(13)}10100071222`],
  ]);
  const seen = await where(r);
  expect(seen).toMatchObject({ 'Przelew A': 'Stałe opłaty', 'Przelew B': 'Stałe opłaty' });
  expect(seen['Zwrot']).not.toBe('Stałe opłaty');
  expect(seen['Opis 10100071222']).toBeNull();
  expect(await kindOf(r, 'taxes')).toMatchObject({ name: 'Podatki i ZUS', fixed: true });

  // The regular payments have the same list, and a kind may come back to them.
  const id = await envelope(r, 'Urzędy');
  await send(r, 'taxes', id);
  await page.goto('/envelopes');
  await page.getByRole('region', { name: 'Stałe opłaty' }).getByRole('button').click();
  const dialog = page.getByRole('dialog');
  await dialog.getByText('Co tu trafia samo').click();
  await expect(dialog.getByRole('list', { name: 'Rodzaje sklepów' })).toContainText('Prąd');
  await dialog.getByLabel('Dodaj rodzaj sklepów').selectOption({ label: 'Podatki i ZUS (Urzędy)' });
  await expect(dialog.getByRole('list', { name: 'Rodzaje sklepów' })).toContainText('Podatki i ZUS');
  expect(await kindOf(r, 'taxes')).toMatchObject({ fixed: true });
});

test('the choice outlives a new name, goes with the envelope and belongs to one home', async ({
  page,
  browser,
}) => {
  await home(page);
  const r = page.request;
  const id = await envelope(r, 'Ubrania');
  await send(r, 'clothes', id);
  await r.patch(`/api/envelopes/${id}`, { data: { name: 'Garderoba' } });
  expect(await kindOf(r, 'clothes')).toMatchObject({ envelopeId: id, place: 'Garderoba' });
  const file = await get(r, 'account/export');
  expect(file.tables.company_kinds).toEqual([{ kind: 'clothes', category_id: expect.any(Number) }]);

  const other = await browser.newPage();
  await home(other);
  expect(await kindOf(other.request, 'clothes')).toMatchObject({ place: 'Zakupy' });
  await upload(other.request, [[`${NOW}-02`, 'MOHITO 5', '', -20]]);
  expect((await where(other.request))['MOHITO 5']).toBe('Zakupy');
  // Somebody else's envelope is not a place to send to.
  expect(
    (await other.request.post('/api/envelopes/kinds', { data: { kind: 'clothes', to: id } })).status(),
  ).toBe(404);

  // Who only looks sees the kinds and cannot change them.
  const { householdId } = await get(r, 'auth/me');
  await joinHousehold(other, householdId, 'viewer');
  await other.goto(`/envelopes?envelope=${id}`);
  const dialog = other.getByRole('dialog');
  await dialog.getByRole('button', { name: 'Co tu trafia samo' }).click();
  await expect(dialog.getByRole('list', { name: 'Rodzaje sklepów' })).toContainText('Odzież');
  await expect(dialog.getByRole('button', { name: /^Usuń|^Dodaj/ })).toHaveCount(0);
  await expect(dialog.getByLabel('Dodaj rodzaj sklepów')).toHaveCount(0);
  expect(
    (await other.request.post('/api/envelopes/kinds', { data: { kind: 'clothes', to: null } })).status(),
  ).toBe(403);
  await other.close();

  // Without the envelope the kind goes where it went at first.
  await r.delete(`/api/envelopes/${id}`);
  expect(await kindOf(r, 'clothes')).toMatchObject({ place: 'Zakupy' });
});
