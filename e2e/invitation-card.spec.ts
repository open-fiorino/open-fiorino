import AxeBuilder from '@axe-core/playwright';
import { readdirSync, readFileSync } from 'node:fs';
import { randomBytes, scryptSync } from 'node:crypto';
import { type APIRequestContext, type Browser, expect, request, test } from '@playwright/test';
import { flaws } from './flaws';
import {
  headerAction,
  inYears,
  joinHousehold,
  mbankFile,
  noSidewaysScroll,
  signUp,
  upload,
  uploadBank,
  xtbFile,
} from './helpers';
import { ownServer } from './own-server';

const PASSWORD = 'zielony-rower-42';
const mail = () => `${crypto.randomUUID()}@example.com`;
const ALL = { crest: true, badges: true, homeBadges: true };

/** Ola with moments of every kind, open and private, own and of the home, in a home with Jan. */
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
    data: { name: 'Rower', target: 2000, monthly: 200, due: inYears(2), initial: 0 },
  });
  await expect
    .poll(async () => (await (await r.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
  const screen = await (await r.get('/api/badges')).json();
  return { page, r, jan, id, householdId, screen };
}
type Moment = { id: string; level: number; home: boolean; private: boolean };

const settings = async (r: APIRequestContext) => (await r.get('/api/profile')).json();
const change = async (r: APIRequestContext, data: object) => {
  const answer = await r.patch('/api/profile', { data });
  expect(answer.status(), await answer.text()).toBe(200);
  return answer.json();
};
const homeInvite = async (r: APIRequestContext, role = 'viewer'): Promise<string> =>
  (await (await r.post('/api/household/invites', { data: { email: mail(), role } })).json()).token;

test('an invitation shows exactly what was switched on and nothing else, also in the source of the page', async ({
  browser,
  playwright,
  baseURL,
}) => {
  const { r, jan, screen } = await ola(browser);
  const got: Moment[] = screen.moments;
  const hidden = got.filter((m) => m.private);
  const open = new Set(got.filter((m) => !m.private).map((m) => m.id));
  expect(hidden.map((m) => m.id)).toEqual(expect.arrayContaining(['tenThousand', 'greenYear']));
  // Private ones may be asked for by hand; they stay out.
  await change(r, { ...ALL, top: ['tenThousand', 'firstPurchase', 'betterTogether'] });
  const guest = await playwright.request.newContext({ baseURL });
  const home = await homeInvite(r);
  const body = await (await guest.get(`/api/public/home-invites/${home}`)).json();
  expect(body).toEqual({
    name: 'Ola',
    crest: { level: screen.level },
    badges: {
      count: open.size,
      top: [
        { id: 'firstPurchase', level: 1, home: false },
        { id: 'betterTogether', level: 1, home: true },
      ],
    },
  });
  expect((await settings(r)).shown).toEqual(body);

  const said: string[] = [];
  for (const path of [
    `/api/public/home-invites/${home}`,
    `/api/auth/invite/${home}`,
    '/api/public/home-invites/unknown',
    `/invite/${home}`,
    '/invite/unknown',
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
    'rules',
    'safetyCushion',
    'patience',
    'private',
    'hidden',
  ];
  for (const text of said) {
    for (const secret of secrets)
      expect.soft(text.replace(/<script.*?<\/script>/g, '')).not.toContain(secret);
    expect.soft(text).not.toMatch(/54\D?321|65\D?432/);
  }

  // Jan's invitation tells nothing of what Ola earned for herself.
  await change(jan.request, ALL);
  const his = await (await guest.get(`/api/public/home-invites/${await homeInvite(jan.request)}`)).text();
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
  expect(mine.badges.top.every((m: Moment) => !m.home)).toBe(true);
  expect((await shown({ top: [] })).badges.top).toEqual([]);
  const both = await shown({ homeBadges: true });
  expect(both.badges.count).toBeGreaterThan(mine.badges.count);
  expect((await shown({ badges: false, homeBadges: false, nickname: '  Olka ' })).name).toBe('Olka');
  expect((await shown({ nickname: '' })).name).toBe('Ola');
  // With the pillar off its moments are neither shown nor counted, and the crest of investing goes.
  await change(r, { badges: true });
  const before = (await settings(r)).shown.badges.count;
  await r.patch('/api/layout/features', { data: { investing: false } });
  expect((await settings(r)).shown.badges?.count ?? 0).toBeLessThan(before);
  expect((await change(r, { crest: true })).shown.crest).toBeUndefined();
  await r.patch('/api/badges/prefs', { data: { off: true } });
  expect((await settings(r)).shown).toEqual({ name: 'Ola' });
  // Only moments may be picked: no rule, no badge that went, and no more than six.
  for (const bad of [
    { top: ['nothing'] },
    { top: ['patience'] },
    { top: ['brokerAccount'] },
    { top: Array(7).fill('firstPurchase') },
    { nickname: 'x'.repeat(41) },
  ])
    expect((await r.patch('/api/profile', { data: bad })).status()).toBe(400);
  await page.close();
});

test('the addresses of profiles and of invitations to the app answer like any unknown one', async ({
  page,
  playwright,
  baseURL,
}) => {
  await signUp(page);
  const guest = await playwright.request.newContext({ baseURL });
  const html = async (r: APIRequestContext, path: string) => {
    const a = await r.get(path);
    return [
      a.status(),
      a.headers()['x-robots-tag'] ?? '',
      a.headers()['cache-control'] ?? '',
      await a.text(),
    ];
  };
  for (const r of [guest, page.request]) {
    const unknown = await html(r, '/nie-ma/abc');
    for (const path of ['/join/abc', '/p/abc']) expect(await html(r, path), path).toEqual(unknown);
    for (const [method, path] of [
      ['GET', '/api/public/profiles/abc'],
      ['GET', '/api/public/app-invites/abc'],
      ['GET', '/api/profile/invites'],
      ['POST', '/api/profile/invites'],
      ['DELETE', '/api/profile/invites/1'],
      ['POST', '/api/profile/link'],
      ['DELETE', '/api/profile/link'],
    ])
      expect((await r.fetch(path, { method })).status(), `${method} ${path}`).toBe(404);
  }
  // Signed in, the app shows its page of an unknown address.
  for (const path of ['/join/abc', '/p/abc', '/nie-ma/abc']) {
    await page.goto(path);
    await expect(page.getByRole('heading', { name: 'Nie ma takiej strony' }), path).toBeVisible();
  }
  // Signed out, both go to signing in, like any other.
  const stranger = await (await page.context().browser()!.newContext()).newPage();
  for (const path of ['/join/abc', '/p/abc']) {
    await stranger.goto(path);
    await expect(stranger).toHaveURL(/\/sign-in/);
  }
  await stranger.close();
  await guest.dispose();
});

test('invitation pages are limited for each address', async () => {
  const server = await ownServer('public', { NEW_ACCOUNTS_PER_HOUR: '1' });
  const guest = await request.newContext({ baseURL: server.baseURL });
  try {
    const status = async () => (await guest.get('/api/public/home-invites/nie-ma')).status();
    for (let i = 0; i < 12; i++) expect(await status()).toBe(404);
    expect(await status()).toBe(429);
    // The page still opens, without a preview.
    expect((await guest.get('/invite/nie-ma')).status()).toBe(200);
  } finally {
    await guest.dispose();
    await server.stop();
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
  await expect(guest.getByText(/herb|odznak/i)).toHaveCount(0);
  expect(await guest.locator('body').innerHTML()).not.toContain('example.com');
  // "Only the name" was the answer, so no crest.
  await expect(guest.getByText(/^\d z 5 zasad$/)).toHaveCount(0);
  expect((await settings(page.request)).asked).toBe(true);
  await noSidewaysScroll(guest);
  await guest.getByLabel('Imię').fill('Ewa');
  await guest.getByLabel('Hasło').fill(PASSWORD);
  await guest.getByRole('button', { name: 'Dołącz do domu' }).click();
  await expect(guest).toHaveURL(/\/dashboard$/);
  const [me, her] = await Promise.all(
    [page, guest].map(async (p) => (await p.request.get('/api/auth/me')).json()),
  );
  expect(her).toMatchObject({ name: 'Ewa', role: 'viewer', householdId: me.householdId });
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
  const token = await homeInvite(r);
  const head = async (path: string) => {
    const html = await (await guest.get(path)).text();
    return Object.fromEntries(
      [...html.matchAll(/<meta property="og:(\w+)" content="([^"]*)" \/>/g)].map((m) => [m[1], m[2]]),
    );
  };
  expect(await head(`/invite/${token}`)).toMatchObject({
    title: '&#60;b&#62;Ola&#60;/b&#62;&#34; zaprasza Cię do wspólnego domu',
    description: 'Herb na poziomie 1',
    image: `${baseURL}/pictures/link-1.jpg`,
  });
  await change(r, { crest: false });
  expect(await head(`/invite/${token}`)).toMatchObject({
    description: 'Domowe finanse w jednym miejscu',
    image: `${baseURL}/pictures/link-0.jpg`,
  });
  for (const path of ['/invite/nie-ma', '/join/nie-ma', '/p/nie-ma'])
    expect(await head(path), path).toEqual({});
  for (let level = 0; level <= 6; level++) {
    const picture = await guest.get(`/pictures/link-${level}.jpg`);
    expect([picture.status(), picture.headers()['content-type']]).toEqual([200, 'image/jpeg']);
  }
  await guest.dispose();
});

test('the switches and the picks work from the keyboard, and the invitation shows the same @phone', async ({
  browser,
}) => {
  const { page } = await ola(browser);
  await page.goto('/badges/invitation');
  await expect(page.getByRole('heading', { name: 'Co pokazuje zaproszenie' })).toBeVisible();
  await expect(page.getByLabel('Serie')).toHaveCount(0);
  const preview = page.getByTestId('profile-preview');
  await expect(preview.getByText('Ola', { exact: true })).toBeVisible();
  await expect(preview.getByText(/^\d z 5 zasad$/)).toHaveCount(0);
  await page.getByLabel('Herb i nazwa poziomu').focus();
  await page.keyboard.press('Space');
  await expect(preview.getByText(/^\d z 5 zasad$/)).toBeVisible();
  await page.getByLabel('Twoje ważne chwile').focus();
  await page.keyboard.press('Space');
  await expect(preview.getByRole('listitem')).toHaveCount(3);
  const picks = page.locator('.pick button');
  await expect(picks.filter({ hasText: 'Pierwsze 10 tysięcy' })).toHaveCount(0);
  const dropped = picks.and(page.locator('[aria-pressed="true"]')).first();
  const old = (await dropped.innerText()).trim();
  await dropped.focus();
  await page.keyboard.press('Enter');
  await expect(preview.getByRole('listitem').filter({ hasText: old })).toHaveCount(0);
  await expect(preview.getByRole('listitem')).toHaveCount(2);
  const added = picks.and(page.locator('[aria-pressed="false"]')).last();
  const name = (await added.innerText()).trim();
  await added.focus();
  await page.keyboard.press('Enter');
  await expect(preview.getByRole('listitem').filter({ hasText: name })).toBeVisible();
  await page.getByLabel('Pseudonim').fill('Olka');
  await page.getByLabel('Pseudonim').blur();
  await expect(preview.getByText('Olka', { exact: true })).toBeVisible();
  const shown = await preview.getByRole('listitem').allInnerTexts();
  expect(shown).toHaveLength(3);

  const guest = await (await browser.newContext()).newPage();
  await guest.goto(`/invite/${await homeInvite(page.request)}`);
  await expect(guest.getByRole('heading', { name: 'Olka zaprasza Cię do wspólnego domu' })).toBeVisible();
  expect(await guest.locator('app-person-card').getByRole('listitem').allInnerTexts()).toEqual(shown);
  await guest.close();
});

test('a switch that was not kept goes back', async ({ page }) => {
  await signUp(page);
  await page.goto('/badges/invitation');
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
  const home = await homeInvite(r, 'child');
  const guest = await (await browser.newContext({ reducedMotion: 'reduce' })).newPage();
  const found: string[] = [];
  for (const path of [`/invite/${home}`, '/invite/nie-ma']) {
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

test('an older server loses its invitations to the app, links of profiles and the badge, and nothing else', async () => {
  test.setTimeout(90_000);
  const DIR = 'apps/api/migrations';
  const salt = randomBytes(16);
  const hash = `${salt.toString('hex')}:${scryptSync(PASSWORD, salt, 64).toString('hex')}`;
  const server = await ownServer('noappinvites', {}, async (db) => {
    await db.query('CREATE TABLE migrations (name text PRIMARY KEY, applied_at timestamptz DEFAULT now())');
    for (const f of readdirSync(DIR)
      .filter((f) => f.endsWith('.sql') && f < '202612252100')
      .sort()) {
      await db.query(readFileSync(`${DIR}/${f}`, 'utf8'));
      await db.query('INSERT INTO migrations (name) VALUES ($1)', [f]);
    }
    await db.query(
      `INSERT INTO households (name) VALUES ('Dom Oli'), ('Dom Ewy');
       INSERT INTO users (email, name, household_id, role, password_hash) VALUES
         ('ola@example.com', 'Ola', 1, 'owner', $1), ('ewa@example.com', 'Ewa', 2, 'owner', $1);
       INSERT INTO app_invites (token_hash, created_by, expires_at, used_at, used_by)
         VALUES ('a', 1, now() + interval '1 day', now(), 2), ('b', 1, now() + interval '1 day', NULL, NULL);
       INSERT INTO invites (household_id, token_hash, email, role, created_by, expires_at)
         VALUES (1, 'c', 'jan@example.com', 'viewer', 1, now() + interval '1 day');
       INSERT INTO public_profiles (user_id, nickname, crest, badges, top, link, link_until)
         VALUES (1, 'Olka', true, true, '{goodAdvice,firstStep}', 'stary-link', now() + interval '1 day');
       INSERT INTO badge_awards (household_id, user_id, badge, earned_on, members) VALUES
         (1, 1, 'goodAdvice', '2026-12-01', '{1}'), (1, 1, 'firstStep', '2026-11-01', '{1}'),
         (2, 2, 'firstStep', '2026-12-02', '{2}');`.replaceAll('$1', `'${hash}'`),
    );
  });
  try {
    expect(await server.sql(`SELECT to_regclass('app_invites') AS t`)).toEqual([{ t: null }]);
    expect(
      await server.sql(
        `SELECT column_name AS c FROM information_schema.columns
         WHERE table_name = 'public_profiles' AND column_name LIKE 'link%'`,
      ),
    ).toEqual([]);
    expect(await server.sql('SELECT nickname, crest, badges, top FROM public_profiles')).toEqual([
      // The crest of rules came later and left only moments among the picks.
      { nickname: 'Olka', crest: true, badges: true, top: [] },
    ]);
    expect(await server.sql('SELECT user_id, badge FROM badge_awards ORDER BY id')).toEqual([
      { user_id: '1', badge: 'firstStep' },
      { user_id: '2', badge: 'firstStep' },
    ]);
    expect(await server.sql('SELECT email FROM invites')).toEqual([{ email: 'jan@example.com' }]);
    expect(await server.sql('SELECT email FROM users ORDER BY id')).toEqual([
      { email: 'ola@example.com' },
      { email: 'ewa@example.com' },
    ]);

    for (const email of ['ola@example.com', 'ewa@example.com']) {
      const r = await request.newContext({ baseURL: server.baseURL });
      expect((await r.post('/api/auth/login', { data: { email, password: PASSWORD } })).ok(), email).toBe(
        true,
      );
      const screen = await (await r.get('/api/badges')).json();
      expect(screen).toMatchObject({ off: false, level: 1 });
      // Kept in the table, a badge that went is no moment.
      expect(screen.moments.map((m: Moment) => m.id)).toEqual([]);
      await r.dispose();
    }
  } finally {
    await server.stop();
  }
});
