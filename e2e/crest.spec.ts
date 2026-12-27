import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, request, test } from '@playwright/test';
import {
  headerAction,
  importBrokerFile,
  joinHousehold,
  noSidewaysScroll,
  signUp,
  sql,
  xtbFile,
} from './helpers';

const XTB = xtbFile([
  ['Deposit', null, '2020-01-02T08:00:00', 5000, 'Blik'],
  ['Stock purchase', 'AAA.PL', '2020-01-02T10:00:00', -1000, 'OPEN BUY 10 @ 100.00'],
]);

async function withFile(page: Page) {
  await signUp(page);
  await page.goto('/import');
  await importBrokerFile(page, XTB);
  // The prices come after the file; results wait for them.
  await expect
    .poll(async () => {
      const p = await (await page.request.get('/api/investments/portfolio')).json();
      return p.holdings.length > 0 && !p.syncing;
    })
    .toBe(true);
}
const crest = (page: Page) => page.getByTestId('crest');
const moments = (page: Page) => page.getByTestId('moments');
const rule = (page: Page, name: string) => crest(page).getByRole('button', { name: new RegExp(`^${name}`) });

const onPhone = (page: Page) => (page.viewportSize()?.width ?? 1280) < 700;

/** The menu of the person: the name in the band on a computer, "More" on a phone. */
async function personMenu(page: Page) {
  if (onPhone(page)) {
    await page.getByRole('navigation', { name: 'Nawigacja' }).getByRole('button', { name: 'Więcej' }).click();
    return page.getByRole('dialog');
  }
  await page.locator('app-person-menu button[aria-haspopup]').click();
  return page.locator('app-person-menu [popover]');
}

test('a file brings the crest: the level, the sentence, five rules and moments that happened @phone', async ({
  page,
}) => {
  await withFile(page);
  await page.goto('/dashboard');
  const news = page.getByTestId('todo-news');
  await expect(news).toContainText('Herb i ważne chwile z Twoich danych są gotowe');
  await noSidewaysScroll(page);
  await news.getByRole('link', { name: 'Zobacz' }).click();

  await expect(page).toHaveURL(/\/crest$/);
  await expect(page.getByRole('heading', { name: 'Mój herb', level: 1 })).toBeVisible();
  await expect(crest(page).getByText('Początkujący inwestor')).toBeVisible();
  await expect(crest(page).getByText('1 z 5 zasad').first()).toBeVisible();
  await expect(crest(page).getByText('Trzymasz inwestycje latami.')).toBeVisible();
  await expect(crest(page).locator('.rule')).toHaveCount(5);
  await expect(rule(page, 'Spełniona Cierpliwość')).toContainText('Najstarszy zakup trzymasz');
  await expect(rule(page, 'Jeszcze nie Poduszka')).toContainText('Nie wiadomo');
  await expect(rule(page, 'Jeszcze nie Rozłożone ryzyko')).toContainText(
    'Najbliżej: na razie 1 rodzaj aktywów',
  );

  await expect(crest(page).getByText(/^Wpłata na IKE lub IKZE/)).toBeHidden();
  const future = rule(page, 'Jeszcze nie Konto na przyszłość');
  await expect(future).toContainText('Jeszcze bez wpłaty');
  await future.click();
  await expect(future).toHaveAttribute('aria-expanded', 'true');
  await expect(crest(page).getByText(/^Wpłata na IKE lub IKZE\. Pieniądze odłożone/)).toBeVisible();
  const patience = rule(page, 'Spełniona Cierpliwość');
  await patience.click();
  await expect(crest(page).getByText('Spełniona pierwszy raz 2 sty 2023')).toBeVisible();

  await expect(moments(page).getByRole('button', { name: /^Pierwsza inwestycja/ })).toContainText(
    '2 sty 2020',
  );
  await expect(moments(page).getByRole('button', { name: /^Staż inwestora: 5 lat/ })).toContainText(
    '2 sty 2025',
  );
  const first = moments(page).getByRole('button').first();
  await first.click();
  await expect(first).toHaveAttribute('aria-expanded', 'true');
  // Streaks stand on the screens they are about.
  await expect(page.getByText('Passy')).toHaveCount(0);
  await expect(page.getByTestId('sign-orchard')).toHaveCount(0);
  await noSidewaysScroll(page);

  // The message was heard: it does not come back.
  await page.goto('/dashboard');
  await expect(page.locator('.cards > *').first()).toBeVisible();
  await page.waitForLoadState('networkidle');
  await expect(news).toHaveCount(0);
});

test('no points, no filters and nothing still to earn on the screen', async ({ page }) => {
  await withFile(page);
  await page.goto('/crest');
  await expect(moments(page).getByRole('button').first()).toBeVisible();
  const text = (await page.locator('app-crest-page').innerText()).toLowerCase();
  expect(text).not.toMatch(/punkt|pkt|do zdobycia|odznak/);
  await expect(page.locator('app-crest-page ui-segmented, app-crest-page app-filter-bar')).toHaveCount(0);
  await expect(page.getByText('Pierwsza obligacja')).toHaveCount(0);
  await expect(page.getByText('Prezent pod choinkę')).toHaveCount(0);
  const { violations } = await new AxeBuilder({ page }).analyze();
  expect(violations.map((v) => v.id)).toEqual([]);
});

test('the screen opens from the menu of the person, by search and from the old address @phone', async ({
  page,
}) => {
  await signUp(page);
  await page.goto('/dashboard');
  await expect(page.locator('app-shell nav a[href="/badges"]')).toHaveCount(0);
  await (await personMenu(page)).getByRole('link', { name: /^(Mój herb|Odznaki)$/ }).click();
  await expect(page).toHaveURL(/\/crest$/);
  await expect(page.getByRole('heading', { name: 'Mój herb', level: 1 })).toBeVisible();

  await page.goto('/badges');
  await expect(page).toHaveURL(/\/crest$/);
  await expect(page.getByRole('heading', { name: 'Mój herb', level: 1 })).toBeVisible();

  await page.goto('/dashboard');
  if (onPhone(page))
    await (await personMenu(page)).getByRole('button', { name: 'Szukaj albo zapytaj' }).click();
  else {
    await page.locator('app-shell main').waitFor();
    await page.keyboard.press('Control+k');
  }
  const box = page.getByRole('combobox', { name: /Ekran, transakcja/ });
  await box.fill('odznaki');
  await page
    .getByRole('group', { name: 'Ekrany' })
    .getByRole('option', { name: /Mój herb/ })
    .click();
  await expect(page).toHaveURL(/\/crest$/);
});

test('hidden as a whole, it leaves the menu of the person and comes back', async ({ page }) => {
  await signUp(page);
  await page.goto('/crest');
  await (await headerAction(page, 'Ustawienia herbu')).click();
  await page
    .getByRole('dialog', { name: 'Ustawienia herbu' })
    .getByRole('button', { name: 'Ukryj herb' })
    .click();
  await expect(page.getByRole('heading', { name: 'Herb jest ukryty' })).toBeVisible();
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect((await personMenu(page)).getByRole('link', { name: /^(Mój herb|Odznaki)$/ })).toHaveCount(0);
  await page.goto('/crest');
  await page.getByRole('button', { name: 'Pokaż herb' }).click();
  await expect(page.getByTestId('moments')).toBeVisible();
});

test('a home without investing and a child see moments only', async ({ browser, page }) => {
  await withFile(page);
  const { householdId } = await (await page.request.get('/api/auth/me')).json();
  await page.request.patch('/api/layout/features', { data: { investing: false } });
  await page.goto('/crest');
  await expect(moments(page)).toBeVisible();
  await expect(crest(page)).toHaveCount(0);
  await expect(page.getByRole('button', { name: /^Sad/ })).toHaveCount(0);

  const kid = await (await browser.newContext()).newPage();
  await signUp(kid);
  await joinHousehold(kid, householdId, 'child');
  // A change in the home works it out anew.
  await page.request.patch('/api/auth/me', { data: { name: 'Ola' } });
  await kid.goto('/crest');
  await expect(moments(kid).getByRole('button', { name: /^Razem raźniej/ })).toBeVisible();
  await expect(crest(kid)).toHaveCount(0);
  await expect(kid.getByText('Passy')).toHaveCount(0);
  await kid.close();
});

test('an invitation shows the new crest and picked moments, nothing private, and a gone pick is left out', async ({
  page,
  baseURL,
}) => {
  await withFile(page);
  const r = page.request;
  await r.patch('/api/auth/me', { data: { name: 'Ola' } });
  await r.get('/api/badges');
  const me = (await (await r.get('/api/auth/me')).json()).id;
  const set = await r.patch('/api/profile', {
    data: { crest: true, badges: true, top: ['firstPurchase', 'investingYears'], asked: true },
  });
  expect(set.status()).toBe(200);
  expect((await r.patch('/api/profile', { data: { top: ['hotMonth'] } })).status()).toBe(400);
  // A pick from before, of a badge that went.
  await sql(
    `UPDATE public_profiles SET top = '{brokerAccount,firstPurchase,investingYears}' WHERE user_id = $1`,
    [me],
  );
  const settings = await (await r.get('/api/profile')).json();
  expect(settings.top).toEqual(['firstPurchase', 'investingYears']);

  const { token } = await (
    await r.post('/api/household/invites', { data: { email: 'jan@example.com', role: 'viewer' } })
  ).json();
  const stranger = await request.newContext({ baseURL });
  const shown = await (await stranger.get(`/api/public/home-invites/${token}`)).json();
  expect(shown).toEqual({
    name: 'Ola',
    crest: { level: 2 },
    badges: {
      count: shown.badges.count,
      top: [
        { id: 'firstPurchase', level: 1, home: false },
        { id: 'investingYears', level: 2, home: false },
      ],
    },
  });
  expect(JSON.stringify(shown)).not.toMatch(/patience|rule|points|brokerAccount/);

  await page.context().clearCookies();
  await page.goto(`/invite/${token}`);
  await expect(page.getByText('Początkujący inwestor')).toBeVisible();
  await expect(page.getByText('1 z 5 zasad')).toBeVisible();
  await expect(page.getByText('Pierwsza inwestycja')).toBeVisible();
  await expect(page.getByText('Staż inwestora: 5 lat')).toBeVisible();
  await stranger.dispose();
});
