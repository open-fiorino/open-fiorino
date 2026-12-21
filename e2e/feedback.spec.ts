import { randomUUID } from 'node:crypto';
import { type APIRequestContext, expect, test } from '@playwright/test';
import { noSidewaysScroll, signInAdmin, signUp } from './helpers';

/** A word no other test uses, so lists shared by all accounts stay predictable. */
const tag = () => `x${randomUUID().replace(/-/g, '').slice(0, 9)}`;

const post = (request: APIRequestContext, data: object) =>
  request.post('/api/feedback', { data: { kind: 'idea', body: '', public: true, ...data } });

test('write an idea, see a similar one, vote and find it in the list @phone', async ({ browser, page }) => {
  const word = tag();
  const other = await browser.newPage();
  await signUp(other);
  await post(other.request, { title: `Import wyciągów ${word} z banku` });

  await signUp(page);
  await page.goto('/feedback');
  await expect(page.getByRole('heading', { name: 'Pomysły i błędy' })).toBeVisible();
  await page.getByLabel('Twój pomysł w jednym zdaniu').fill(`Chcę ${word} w PDF`);
  const similar = page.getByRole('group', { name: 'Podobne zgłoszenia' });
  const vote = similar.getByRole('button', { name: new RegExp(`Zagłosuj: Import wyciągów ${word}`) });
  await expect(vote).toBeVisible();
  await vote.click();
  await expect(similar.getByRole('button', { name: /Cofnij głos: Import wyciągów.*1\sgłos/ })).toBeVisible();

  await page.getByLabel('Opisz dokładniej').fill('Bank daje tylko plik PDF.');
  await page.getByRole('button', { name: 'Opublikuj' }).click();
  await expect(page.getByText('Dziękujemy! Zgłoszenie jest na liście publicznej.')).toBeVisible();
  const tabs = page.getByRole('group', { name: 'Które zgłoszenia' });
  await expect(tabs.getByRole('button', { name: /^Moje/, pressed: true })).toBeVisible();
  const mine = page.getByRole('listitem').filter({ hasText: `Chcę ${word} w PDF` });
  await expect(mine).toContainText('Twoje');
  await expect(mine).not.toContainText('Nowe');

  await tabs.getByRole('button', { name: /^Publiczne/ }).click();
  await page.getByLabel('Szukaj', { exact: true }).fill(word);
  await expect(page.getByRole('listitem')).toHaveCount(2);
  await noSidewaysScroll(page);
  await other.close();
});

test('a private report is seen only by its author and the administrator', async ({ browser }) => {
  const [author, stranger, admin] = await Promise.all([
    browser.newPage(),
    browser.newPage(),
    browser.newPage(),
  ]);
  await signUp(author);
  await signUp(stranger);
  await signInAdmin(admin);
  const word = tag();
  const item = await (
    await post(author.request, { kind: 'bug', title: `Brak wyciągu ${word}`, public: false })
  ).json();

  for (const q of ['', 'public=false', 'mine=true', `q=${word}`]) {
    expect((await (await stranger.request.get(`/api/feedback?${q}`)).json()).items, q).not.toContainEqual(
      expect.objectContaining({ id: item.id }),
    );
  }
  expect(await (await stranger.request.get(`/api/feedback/similar?title=${word}`)).json()).toEqual([]);
  expect((await stranger.request.put(`/api/feedback/${item.id}/vote`)).status()).toBe(404);
  expect((await stranger.request.patch(`/api/feedback/${item.id}`, { data: { reply: 'x' } })).status()).toBe(
    403,
  );
  expect((await (await stranger.request.get('/api/feedback/summary')).json()).admin).toBe(false);

  const seen = await (await admin.request.get(`/api/feedback?public=false&q=${word}`)).json();
  expect(seen.items).toEqual([expect.objectContaining({ id: item.id, mine: false, public: false })]);
  await admin.goto(`/feedback?tab=private`);
  const row = admin.getByRole('listitem').filter({ hasText: `Brak wyciągu ${word}` });
  await row.getByRole('button', { name: 'Odpowiedz' }).click();
  await admin.getByLabel('Status').selectOption({ label: 'Gotowe' });
  await admin.getByLabel('Odpowiedź', { exact: true }).fill('Poprawione, wgraj plik jeszcze raz.');
  await admin.getByRole('button', { name: 'Zapisz odpowiedź' }).click();
  await expect(row).toContainText('Gotowe');

  await author.goto('/feedback?tab=mine');
  const mine = author.getByRole('listitem').filter({ hasText: `Brak wyciągu ${word}` });
  await expect(mine).toContainText('Odpowiedź administratora');
  await expect(mine).toContainText('Poprawione, wgraj plik jeszcze raz.');
  await expect(mine).toContainText('Widzi tylko administrator');
  await Promise.all([author.close(), stranger.close(), admin.close()]);
});

test('a public report does not reveal its author, not even in the API', async ({ browser }) => {
  const [author, reader] = await Promise.all([browser.newPage(), browser.newPage()]);
  await signUp(author);
  await signUp(reader);
  const me = await (await author.request.get('/api/auth/me')).json();
  const word = tag();
  const item = await (await post(author.request, { title: `Ciemny motyw ${word}` })).json();

  const answers = [
    await (await reader.request.get(`/api/feedback?q=${word}`)).json(),
    await (await reader.request.get(`/api/feedback/similar?title=${word}`)).json(),
    await (await reader.request.put(`/api/feedback/${item.id}/vote`)).json(),
  ];
  const text = JSON.stringify(answers);
  expect(text).toContain(word);
  expect(text).not.toContain(me.email);
  expect(text).not.toContain(`"${me.id}"`);
  expect(text).not.toMatch(/user|author|email|name/i);
  expect(answers[0].items[0]).toEqual({
    id: item.id,
    kind: 'idea',
    title: `Ciemny motyw ${word}`,
    body: '',
    public: true,
    status: 'new',
    reply: '',
    createdAt: expect.any(String),
    votes: 0,
    voted: false,
    mine: false,
  });
  await author.close();
  await reader.close();
});

test('one vote per person', async ({ browser }) => {
  const [a, b] = await Promise.all([browser.newPage(), browser.newPage()]);
  await signUp(a);
  await signUp(b);
  const item = await (await post(a.request, { title: `Głosowanie ${tag()}` })).json();
  expect(await (await b.request.put(`/api/feedback/${item.id}/vote`)).json()).toMatchObject({
    votes: 1,
    voted: true,
  });
  expect(await (await b.request.put(`/api/feedback/${item.id}/vote`)).json()).toMatchObject({ votes: 1 });
  expect(await (await a.request.put(`/api/feedback/${item.id}/vote`)).json()).toMatchObject({ votes: 2 });
  expect(await (await b.request.delete(`/api/feedback/${item.id}/vote`)).json()).toMatchObject({
    votes: 1,
    voted: false,
  });
  await a.close();
  await b.close();
});

test('at most ten reports an hour', async ({ page }) => {
  await signUp(page);
  const all = await Promise.all(
    Array.from({ length: 11 }, (_, i) => post(page.request, { title: `Zgłoszenie numer ${i + 1}` })),
  );
  const codes = all.map((r) => r.status()).sort();
  expect(codes.filter((c) => c === 201)).toHaveLength(10);
  expect(codes.filter((c) => c === 429)).toHaveLength(1);

  await page.goto('/feedback');
  await page.getByLabel('Twój pomysł w jednym zdaniu').fill('Jeszcze jeden pomysł');
  await page.getByRole('button', { name: 'Opublikuj' }).click();
  await expect(
    page.getByText('Możesz wysłać najwyżej 10 zgłoszeń na godzinę. Spróbuj ponownie później.'),
  ).toBeVisible();
});
