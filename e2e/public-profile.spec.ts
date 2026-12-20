import AxeBuilder from '@axe-core/playwright';
import { type APIRequestContext, type Browser, expect, request, test } from '@playwright/test';
import { flaws } from './flaws';
import {
  headerAction,
  joinHousehold,
  mbankFile,
  noSidewaysScroll,
  signUp,
  sql,
  upload,
  uploadBank,
  xtbFile,
} from './helpers';
import { ownServer } from './own-server';

const PASSWORD = 'zielony-rower-42';
const mail = () => `${crypto.randomUUID()}@example.com`;
const ALL = { crest: true, badges: true, homeBadges: true, streaks: true };

/** Ola with badges of every kind, open and private, in a home with Jan. */
async function ola(browser: Browser) {
  const page = await (await browser.newContext()).newPage();
  await signUp(page);
  const r = page.request;
  await r.patch('/api/auth/me', { data: { name: 'Ola', household: 'Dom Tajny' } });
  const { id, householdId } = await (await r.get('/api/auth/me')).json();
  const jan = await (await browser.newContext()).newPage();
  await signUp(jan);
  await jan.request.patch('/api/auth/me', { data: { name: 'Janisław' } });
  await joinHousehold(jan, householdId, 'owner');
  await upload(
    r,
    xtbFile([
      ['Deposit', null, '2020-01-02T08:00:00', 54321.09, 'Blik'],
      ['Stock purchase', 'AAA.PL', '2020-01-02T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
    ]),
  );
  await uploadBank(r, mbankFile([['2026-10-05', 'Premia', 'Firma Przykład', 65432.1, 65432.1]]));
  await r.post('/api/savings/jars', {
    data: { name: 'Rower', target: 2000, monthly: 200, due: '2028-06', initial: 0 },
  });
  await r.get('/api/account/export');
  await expect
    .poll(async () => (await (await r.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
  const screen = await (await r.get('/api/badges')).json();
  return { page, r, jan, id, householdId, screen };
}
type Badge = { id: string; home: boolean; private: boolean; levels: (string | null)[] };

const settings = async (r: APIRequestContext) => (await r.get('/api/profile')).json();
const change = async (r: APIRequestContext, data: object) => {
  const answer = await r.patch('/api/profile', { data });
  expect(answer.status(), await answer.text()).toBe(200);
  return answer.json();
};
const link = async (r: APIRequestContext): Promise<string> =>
  (await (await r.post('/api/profile/link')).json()).link.link;

test('others get exactly what was switched on and nothing else, also in the source of the pages', async ({
  browser,
  playwright,
  baseURL,
}) => {
  const { r, jan, screen } = await ola(browser);
  const got: Badge[] = screen.badges.filter((b: Badge) => b.levels[0]);
  const hidden = got.filter((b) => b.private);
  const open = got.filter((b) => !b.private);
  expect(hidden.map((b) => b.id)).toEqual(expect.arrayContaining(['brokerAccount', 'tenThousand']));
  // Private ones may be asked for by hand; they stay out.
  await change(r, { ...ALL, top: ['brokerAccount', 'firstPurchase', 'backup'] });
  const guest = await playwright.request.newContext({ baseURL });
  const address = await link(r);
  const answer = await guest.get(`/api/public/profiles/${address}`);
  const body = await answer.json();
  expect(body).toEqual({
    name: 'Ola',
    crest: { level: screen.crest.level },
    badges: {
      count: open.length,
      top: [
        { id: 'firstPurchase', level: 1, home: false },
        { id: 'backup', level: 1, home: true },
      ],
    },
    streaks: expect.any(Array),
  });
  for (const s of body.streaks) expect(Object.keys(s).sort()).toEqual(['home', 'id', 'months']);
  expect((await settings(r)).shown).toEqual(body);

  const app = (await (await r.post('/api/profile/invites')).json()).token;
  const home = (
    await (await r.post('/api/household/invites', { data: { email: mail(), role: 'viewer' } })).json()
  ).token;
  const said: string[] = [];
  for (const path of [
    `/api/public/profiles/${address}`,
    `/api/public/app-invites/${app}`,
    `/api/public/home-invites/${home}`,
    `/api/auth/invite/${home}`,
    '/api/public/profiles/unknown',
    '/api/public/app-invites/unknown',
    `/p/${address}`,
    `/join/${app}`,
    `/invite/${home}`,
    '/p/unknown',
  ]) {
    const a = await guest.get(path);
    expect(a.headers()['x-robots-tag'], path).toContain('noindex');
    said.push(await a.text());
  }
  const secrets = [
    ...hidden.map((b) => `"${b.id}"`),
    'Janisław',
    'Dom Tajny',
    'XTB',
    'mBank',
    'Rower',
    'example.com',
    'points',
    'private',
    'hidden',
    `${screen.points}`,
  ];
  for (const text of said) {
    for (const secret of secrets)
      expect.soft(text.replace(/<script.*?<\/script>/g, '')).not.toContain(secret);
    expect.soft(text).not.toMatch(/54\D?321|65\D?432/);
  }

  // Jan's own profile tells nothing of what Ola earned for herself.
  await change(jan.request, ALL);
  const his = await (await guest.get(`/api/public/profiles/${await link(jan.request)}`)).text();
  expect(his).toContain('Janisław');
  expect(his).not.toMatch(/firstPurchase|Ola/);
  await guest.dispose();
});

test('at first others see the name alone; each switch and a nickname change only their part', async ({
  browser,
}) => {
  const { r, page } = await ola(browser);
  const shown = async (data: object) => (await change(r, data)).shown;
  expect((await settings(r)).shown).toEqual({ name: 'Ola' });
  expect(Object.keys(await shown({ crest: true }))).toEqual(['name', 'crest']);
  const mine = await shown({ crest: false, badges: true });
  expect(Object.keys(mine)).toEqual(['name', 'badges']);
  // Three are picked for the person at first; an empty choice stays empty.
  expect(mine.badges.top).toHaveLength(3);
  expect(mine.badges.top.every((b: Badge) => !b.home)).toBe(true);
  expect((await shown({ top: [] })).badges.top).toEqual([]);
  const both = await shown({ homeBadges: true });
  expect(both.badges.count).toBeGreaterThan(mine.badges.count);
  expect((await shown({ badges: false, homeBadges: false, nickname: '  Olka ' })).name).toBe('Olka');
  expect((await shown({ nickname: '' })).name).toBe('Ola');
  // With the pillar off its badges are neither shown nor counted.
  await change(r, { badges: true });
  const before = (await settings(r)).shown.badges.count;
  await r.patch('/api/layout/features', { data: { investing: false } });
  expect((await settings(r)).shown.badges?.count ?? 0).toBeLessThan(before);
  await r.patch('/api/badges/prefs', { data: { off: true } });
  expect((await settings(r)).shown).toEqual({ name: 'Ola' });
  for (const bad of [{ top: ['nothing'] }, { top: Array(7).fill('team') }, { nickname: 'x'.repeat(41) }])
    expect((await r.patch('/api/profile', { data: bad })).status()).toBe(400);
  await page.close();
});

test('a link unknown, replaced, taken back, expired and one of a person without access look the same', async ({
  browser,
  playwright,
  baseURL,
}) => {
  const { r, id, jan } = await ola(browser);
  await change(r, ALL);
  const guest = await playwright.request.newContext({ baseURL });
  const ask = async (l: string) => {
    const [api, page] = [await guest.get(`/api/public/profiles/${l}`), await guest.get(`/p/${l}`)];
    return [api.status(), await api.text(), page.status(), await page.text()];
  };
  const unknown = await ask('nie-ma');
  expect(unknown[0]).toBe(404);
  const first = await link(r);
  expect((await ask(first))[0]).toBe(200);
  const second = await link(r);
  expect(await ask(first)).toEqual(unknown);
  await sql(`UPDATE public_profiles SET link_until = now() - interval '1 minute' WHERE user_id = $1`, [id]);
  expect(await ask(second)).toEqual(unknown);
  expect((await settings(r)).link).toBeNull();
  const third = await link(r);
  await r.delete('/api/profile/link');
  expect(await ask(third)).toEqual(unknown);
  const fourth = await link(r);
  await jan.request.post(`/api/household/members/${id}/revoke`);
  expect(await ask(fourth)).toEqual(unknown);
  await guest.dispose();
});

test('public pages are limited for each address', async () => {
  const server = await ownServer('public', { NEW_ACCOUNTS_PER_HOUR: '1' });
  const guest = await request.newContext({ baseURL: server.baseURL });
  try {
    const status = async () => (await guest.get('/api/public/profiles/nie-ma')).status();
    for (let i = 0; i < 12; i++) expect(await status()).toBe(404);
    expect(await status()).toBe(429);
    // The page still opens, without a preview.
    expect((await guest.get('/p/nie-ma')).status()).toBe(200);
  } finally {
    await guest.dispose();
    await server.stop();
  }
});

test('an invitation to the app gives an account of its own, once, and a badge after the first data @phone', async ({
  browser,
  page,
}) => {
  await signUp(page);
  await page.request.patch('/api/auth/me', { data: { name: 'Ola' } });
  await uploadBank(page.request, mbankFile([['2026-10-05', 'Premia', 'Firma Przykład', 65432.1, 65432.1]]));
  await page.request.get('/api/badges');
  await page.goto('/badges/profile');
  await page.getByRole('button', { name: 'Zaproś do Bilansu' }).click();
  // Asked once what an invitation shows.
  const dialog = page.getByRole('dialog', { name: 'Zaproś do Bilansu' });
  await expect(dialog.getByRole('button', { name: /^Tylko imię/ })).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByRole('button', { name: /^Imię, herb i odznaki/ }).click();
  await dialog.getByRole('button', { name: 'Utwórz link' }).click();
  const address = await dialog.getByTestId('invite-link').locator('pre').innerText();
  await dialog.getByRole('button', { name: 'Gotowe' }).click();
  await expect(page.getByLabel('Herb i nazwa poziomu')).toBeChecked();
  await page.getByRole('button', { name: 'Zaproś do Bilansu' }).click();
  await expect(dialog.getByRole('button', { name: 'Utwórz link' })).toBeVisible();
  await expect(dialog.getByText('Co pokazać w zaproszeniach?')).toHaveCount(0);
  await page.keyboard.press('Escape');

  const guest = await (await browser.newContext({ viewport: page.viewportSize() })).newPage();
  await guest.goto(address);
  await expect(guest.getByRole('heading', { name: 'Ola zaprasza Cię do Bilansu' })).toBeVisible();
  await expect(guest.getByText(/^Poziom 1, Tarcza/)).toBeVisible();
  await expect(guest.getByText('Osobne konta: Ola nie zobaczy Twoich pieniędzy')).toBeVisible();
  await noSidewaysScroll(guest);
  await guest.getByLabel('Imię').fill('Ewa');
  await guest.getByLabel('E-mail').fill(mail());
  await guest.getByLabel('Hasło').fill(PASSWORD);
  await guest.getByRole('button', { name: 'Załóż konto' }).click();
  await expect(guest).toHaveURL(/\/start/);
  const [me, her] = await Promise.all(
    [page, guest].map(async (p) => (await p.request.get('/api/auth/me')).json()),
  );
  expect(her).toMatchObject({ name: 'Ewa', role: 'owner' });
  expect(her.householdId).not.toBe(me.householdId);
  expect(await (await guest.request.get('/api/bank/accounts')).json()).toEqual([]);
  expect((await (await page.request.get('/api/household')).json()).people).toHaveLength(1);

  // Used: gone from the list, and for others it is as if it never was.
  await page.reload();
  await expect(page.getByText(/^Link z .*, ważny do/)).toHaveCount(0);
  await guest.goto(address);
  await expect(guest.getByRole('heading', { name: 'Ten link już nie działa' })).toBeVisible();

  const advice = async () =>
    (await (await page.request.get('/api/badges')).json()).badges.find((b: Badge) => b.id === 'goodAdvice')
      .levels[0];
  expect(await advice()).toBeNull();
  await uploadBank(guest.request, mbankFile([['2026-11-05', 'Zakupy', 'Sklep', -20, 980]]));
  expect(await advice()).not.toBeNull();
  await guest.close();
});

test('an invitation of one kind never opens the other, and works for one person', async ({
  page,
  playwright,
  baseURL,
}) => {
  await signUp(page);
  const r = page.request;
  const guest = await playwright.request.newContext({ baseURL });
  const app = async () =>
    (await (await r.post('/api/profile/invites')).json()) as { id: number; token: string };
  const register = (invite: string) =>
    guest.post('/api/auth/register', { data: { email: mail(), password: PASSWORD, name: 'Ewa', invite } });
  const people = async () => (await (await r.get('/api/household')).json()).people.length;

  const one = await app();
  const home = await (
    await r.post('/api/household/invites', { data: { email: mail(), role: 'viewer' } })
  ).json();
  const join = await guest.post('/api/auth/join', {
    data: { token: one.token, password: PASSWORD, name: 'Ewa' },
  });
  expect(join.status()).toBe(404);
  expect((await register(home.token)).status()).toBe(404);
  expect((await guest.get(`/api/public/home-invites/${one.token}`)).status()).toBe(404);
  expect((await guest.get(`/api/public/app-invites/${home.token}`)).status()).toBe(404);

  const both = await Promise.all([register(one.token), register(one.token), register(one.token)]);
  expect(both.map((a) => a.status()).sort()).toEqual([201, 404, 404]);
  expect(await people()).toBe(1);

  const back = await app();
  expect((await r.delete(`/api/profile/invites/${back.id}`)).status()).toBe(204);
  const old = await app();
  await sql(`UPDATE app_invites SET expires_at = now() - interval '1 minute' WHERE id = $1`, [old.id]);
  for (const token of [back.token, old.token, 'nie-ma']) {
    expect((await register(token)).status()).toBe(404);
    expect((await guest.get(`/api/public/app-invites/${token}`)).status()).toBe(404);
  }
  await guest.dispose();
});

test('with sign-up for the first account only the person who made it invites to the app; closed, nobody', async () => {
  for (const mode of ['first', 'closed'] as const) {
    const server = await ownServer(`invites_${mode}`, { SIGNUP: mode, NEW_ACCOUNTS_PER_HOUR: '100' });
    const [admin, guest] = await Promise.all(
      [1, 2].map(() => request.newContext({ baseURL: server.baseURL })),
    );
    try {
      const allowed = async (r: APIRequestContext) =>
        (await (await r.get('/api/profile/invites')).json()).allowed;
      if (mode === 'closed') {
        expect(
          (
            await admin!.post('/api/auth/register', {
              data: { email: mail(), password: PASSWORD, name: 'A' },
            })
          ).status(),
        ).toBe(403);
        continue;
      }
      await admin!.post('/api/auth/register', { data: { email: mail(), password: PASSWORD, name: 'Ola' } });
      expect(await allowed(admin!)).toBe(true);
      const { token } = await (await admin!.post('/api/profile/invites')).json();
      const register = (data: object) =>
        guest!.post('/api/auth/register', {
          data: { email: mail(), password: PASSWORD, name: 'Ewa', ...data },
        });
      expect((await register({})).status()).toBe(403);
      expect((await register({ invite: token })).status()).toBe(201);
      expect(await allowed(guest!)).toBe(false);
      expect((await guest!.post('/api/profile/invites')).status()).toBe(403);
    } finally {
      for (const c of [admin!, guest!]) await c.dispose();
      await server.stop();
    }
  }
});

test('an invitation to a home says who invites, what is shared and which role; the narrowest comes first @phone', async ({
  browser,
  page,
}) => {
  await signUp(page);
  await page.request.patch('/api/auth/me', { data: { name: 'Ola' } });
  await page.goto('/household');
  await (await headerAction(page, 'Zaproś osobę')).click();
  const dialog = page.getByRole('dialog', { name: 'Zaproś osobę' });
  await expect(dialog.getByRole('button', { name: /^Tylko imię/ })).toHaveAttribute('aria-pressed', 'true');
  await expect(dialog.getByRole('button', { name: /^Tylko odczyt/ })).toHaveAttribute('aria-pressed', 'true');
  await dialog.getByLabel('E-mail').fill(mail());
  await dialog.getByRole('button', { name: 'Utwórz link' }).click();
  const address = await dialog.getByTestId('invite-link').locator('pre').innerText();
  const guest = await (await browser.newContext({ viewport: page.viewportSize() })).newPage();
  await guest.goto(address);
  await expect(guest.getByRole('heading', { name: 'Ola zaprasza Cię do wspólnego domu' })).toBeVisible();
  await expect(guest.getByText('Zobaczysz wspólne dane tego domu.')).toBeVisible();
  await expect(
    guest.getByText('Twoja rola: tylko odczyt. Nic nie zmienisz ani nie pobierzesz.'),
  ).toBeVisible();
  await expect(guest.getByText(/Do logowania służy adres .•••@e•••\.com/)).toBeVisible();
  expect(await guest.locator('body').innerHTML()).not.toContain('example.com');
  // "Only the name" was the answer, so no crest.
  await expect(guest.getByText(/^Poziom/)).toHaveCount(0);
  expect((await settings(page.request)).asked).toBe(true);
  await guest.close();
});

test('messengers get a title, a line and a picture, with nothing private and no code from a name', async ({
  page,
  playwright,
  baseURL,
}) => {
  await signUp(page);
  const r = page.request;
  await r.patch('/api/auth/me', { data: { name: '<b>Ola</b>"', household: 'Dom Tajny' } });
  await change(r, { crest: true });
  const guest = await playwright.request.newContext({ baseURL });
  const { token } = await (await r.post('/api/profile/invites')).json();
  const head = async (path: string) => {
    const html = await (await guest.get(path)).text();
    return Object.fromEntries(
      [...html.matchAll(/<meta property="og:(\w+)" content="([^"]*)" \/>/g)].map((m) => [m[1], m[2]]),
    );
  };
  const seen = await head(`/join/${token}`);
  expect(seen).toMatchObject({
    title: '&#60;b&#62;Ola&#60;/b&#62;&#34; zaprasza Cię do Bilansu',
    description: 'Herb na poziomie 1',
    image: `${baseURL}/pictures/link-1.jpg`,
  });
  await change(r, { crest: false });
  expect(await head(`/p/${await link(r)}`)).toMatchObject({
    description: 'Domowe finanse w jednym miejscu',
    image: `${baseURL}/pictures/link-0.jpg`,
  });
  expect(await head('/join/nie-ma')).toEqual({});
  for (let level = 0; level <= 6; level++) {
    const picture = await guest.get(`/pictures/link-${level}.jpg`);
    expect([picture.status(), picture.headers()['content-type']]).toEqual([200, 'image/jpeg']);
  }
  await guest.dispose();
});

test('the switches, the picks and the link work from the keyboard, and the page shows the same', async ({
  browser,
}) => {
  const { page } = await ola(browser);
  await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
  await page.goto('/badges/profile');
  const preview = page.getByTestId('profile-preview');
  await expect(preview.getByText('Ola', { exact: true })).toBeVisible();
  await expect(preview.getByText(/^Poziom/)).toHaveCount(0);
  await page.getByLabel('Herb i nazwa poziomu').focus();
  await page.keyboard.press('Space');
  await expect(preview.getByText(/^Poziom/)).toBeVisible();
  await page.getByLabel('Twoje odznaki').focus();
  await page.keyboard.press('Space');
  await expect(preview.getByRole('listitem')).toHaveCount(3);
  const picks = page.locator('.pick button');
  await expect(picks.filter({ hasText: 'Konto maklerskie' })).toHaveCount(0);
  const first = picks.and(page.locator('[aria-pressed="false"]')).first();
  const name = (await first.innerText()).trim();
  await first.focus();
  await page.keyboard.press('Enter');
  await expect(preview.getByRole('listitem').filter({ hasText: name })).toBeVisible();
  await expect(preview.getByRole('listitem')).toHaveCount(4);
  await page.getByLabel('Pseudonim').fill('Olka');
  await page.getByLabel('Pseudonim').blur();
  await expect(preview.getByText('Olka', { exact: true })).toBeVisible();

  await page.getByRole('button', { name: 'Utwórz link do profilu' }).click();
  const address = await page.getByTestId('profile-link').locator('pre').innerText();
  const guest = await (await browser.newContext()).newPage();
  await guest.goto(address);
  await expect(guest.getByRole('heading', { name: 'Olka' })).toBeVisible();
  await expect(guest.getByRole('listitem')).toHaveCount(4);
  await page.getByRole('button', { name: 'Kopiuj link' }).click();
  await expect(page.getByRole('button', { name: 'Skopiowany' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(address);
  await page.getByRole('button', { name: 'Wyłącz link' }).click();
  await expect(page.getByRole('button', { name: 'Utwórz link do profilu' })).toBeVisible();
  await guest.reload();
  await expect(guest.getByRole('heading', { name: 'Ten profil nie jest już dostępny' })).toBeVisible();
});

test('a waiting invitation is taken back on the screen, and a switch that was not kept goes back', async ({
  page,
}) => {
  await signUp(page);
  await page.request.post('/api/profile/invites');
  await page.goto('/badges/profile');
  await expect(page.getByText(/^Link z .*, ważny do/)).toBeVisible();
  await page.getByRole('button', { name: 'Cofnij' }).click();
  await expect(page.getByText('Zaproszenie cofnięte.')).toBeVisible();
  await expect(page.getByText(/^Link z .*, ważny do/)).toHaveCount(0);

  await page.route('**/api/profile', (r) =>
    r.request().method() === 'PATCH' ? r.fulfill({ status: 500, json: {} }) : r.continue(),
  );
  const crest = page.getByLabel('Herb i nazwa poziomu');
  await crest.click();
  await expect(page.locator('ui-notice').filter({ hasText: 'Coś' })).toBeVisible();
  await expect(crest).not.toBeChecked();
});

test('pages for people outside hold at every width, without accessibility violations', async ({
  browser,
}) => {
  test.setTimeout(60_000);
  const { r } = await ola(browser);
  await change(r, { ...ALL, nickname: 'Konstancja Maria Przedsiębiorczyni-Długa' });
  const app = (await (await r.post('/api/profile/invites')).json()).token;
  const home = (
    await (await r.post('/api/household/invites', { data: { email: mail(), role: 'child' } })).json()
  ).token;
  const guest = await (await browser.newContext({ reducedMotion: 'reduce' })).newPage();
  const found: string[] = [];
  for (const path of [
    `/p/${await link(r)}`,
    `/join/${app}`,
    `/invite/${home}`,
    '/p/nie-ma',
    '/join/nie-ma',
  ]) {
    await guest.goto(path);
    await guest.waitForLoadState('networkidle');
    for (const width of [320, 390, 768, 1280]) {
      await guest.setViewportSize({ width, height: 900 });
      await guest.waitForTimeout(60);
      for (const f of await guest.evaluate(flaws)) found.push(`${path} @${width}: ${f}`);
    }
    const { violations } = await new AxeBuilder({ page: guest })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze();
    for (const v of violations) found.push(`${path}: ${v.id} ${v.nodes[0]?.target.join(' ')}`);
  }
  expect(found).toEqual([]);
});
