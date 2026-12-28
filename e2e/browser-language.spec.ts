import { randomUUID } from 'node:crypto';
import { type BrowserContext, expect, type Page, test } from '@playwright/test';
import { mbankFile, uploadBank } from './helpers';
import { browserIn, polishIn, say } from './languages';

/** How the app picks its language: the browser before signing in, the saved choice after. */

const PASSWORD = 'correct-horse';
/** What the household typed or got at its start; it stays as it is in every language. */
const HOME_DATA = ['Ola', 'Nasz dom'];

async function register(context: BrowserContext, language?: 'pl' | 'en') {
  const email = `${randomUUID()}@example.com`;
  const r = await context.request.post('/api/auth/register', {
    data: { email, password: PASSWORD, name: 'Ola' },
  });
  expect(r.ok()).toBe(true);
  if (language) expect((await context.request.patch('/api/auth/me', { data: { language } })).ok()).toBe(true);
  return email;
}

async function signIn(page: Page, email: string, lang: 'pl' | 'en') {
  await page.goto('/sign-in');
  await page.getByLabel(say(lang, 'common.email')).fill(email);
  await page.getByLabel(say(lang, 'common.password'), { exact: true }).fill(PASSWORD);
  await page.getByRole('button', { name: say(lang, 'auth.signIn'), exact: true }).click();
}

async function speaks(page: Page, lang: 'pl' | 'en') {
  await expect(page.locator('html')).toHaveAttribute('lang', lang);
  await expect(page.getByRole('link', { name: say(lang, 'shell.skipToContent') })).toBeAttached();
}

const BROWSERS: [string[], 'pl' | 'en'][] = [
  [['pl-PL'], 'pl'],
  [['en-US'], 'en'],
  [['de-DE'], 'en'],
  [['de-DE', 'pl'], 'pl'],
];

for (const [languages, lang] of BROWSERS) {
  test(`a browser in ${languages.join(', ')} gets the app in ${lang} before and after signing in @phone`, async ({
    browser,
    baseURL,
  }) => {
    const context = await browserIn(browser, baseURL!, languages);
    const page = await context.newPage();
    await page.goto('/sign-in');
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await expect(page.getByRole('button', { name: say(lang, 'auth.signIn'), exact: true })).toBeVisible();
    await expect(page).toHaveTitle(say(lang, 'core.pageTitle', { own: say(lang, 'app.signIn') }));

    await signIn(page, await register(await browserIn(browser, baseURL!, ['pl-PL'])), lang);
    await expect(page).toHaveURL(/\/dashboard$/);
    await speaks(page, lang);
    await context.close();
  });
}

test('English chosen in a Polish browser goes along to a second browser; automatic brings Polish back @phone', async ({
  browser,
  baseURL,
}) => {
  const first = await browserIn(browser, baseURL!, ['pl-PL']);
  const email = await register(first);
  const page = await first.newPage();
  await page.goto('/settings/account');
  await speaks(page, 'pl');
  const field = (lang: 'pl' | 'en') => page.getByLabel(say(lang, 'settings.language'));
  await expect(field('pl').locator('option')).toHaveText([
    'Automatycznie (język przeglądarki)',
    'Polski',
    'English',
  ]);
  await field('pl').selectOption({ label: 'English' });
  await expect(page.getByText(say('en', 'settings.languageSaved'))).toBeVisible();
  await expect(page).toHaveURL(/\/settings\/account$/);
  await speaks(page, 'en');
  await expect(field('en')).toHaveValue(/en/);

  const second = await browserIn(browser, baseURL!, ['pl-PL']);
  const other = await second.newPage();
  await other.goto('/sign-in');
  await expect(other.locator('html')).toHaveAttribute('lang', 'pl');
  await signIn(other, email, 'pl');
  await expect(other).toHaveURL(/\/dashboard$/);
  await speaks(other, 'en');

  await page.reload();
  await field('en').selectOption({ label: say('en', 'settings.languageAuto') });
  await expect(page.getByText(say('pl', 'settings.languageSaved'))).toBeVisible();
  await speaks(page, 'pl');
  await other.reload();
  await speaks(other, 'pl');
  await first.close();
  await second.close();
});

test('signing out of English in a Polish browser leads to the Polish sign-in screen', async ({
  browser,
  baseURL,
}) => {
  const context = await browserIn(browser, baseURL!, ['pl-PL']);
  await register(context, 'en');
  const page = await context.newPage();
  await page.goto('/settings/account');
  await speaks(page, 'en');
  await context.request.post('/api/auth/logout');
  await page.goto('/sign-in');
  await expect(page.locator('html')).toHaveAttribute('lang', 'pl');
  await context.close();
});

test('a server error in a form, the page title and the language of the page follow the choice', async ({
  browser,
  baseURL,
}) => {
  for (const [languages, choice, lang] of [
    [['pl-PL'], 'en', 'en'],
    [['en-US'], 'pl', 'pl'],
  ] as const) {
    const context = await browserIn(browser, baseURL!, [...languages]);
    await register(context, choice);
    const page = await context.newPage();
    await page.goto('/settings/account');
    await expect(page.locator('html')).toHaveAttribute('lang', lang);
    await expect(page).toHaveTitle(say(lang, 'core.pageTitle', { own: say(lang, 'settings.yourAccount') }));
    const name = page.getByLabel(say(lang, 'settings.firstName'));
    await name.fill(' ');
    await name.blur();
    await expect(page.locator('app-profile-card ui-notice')).toHaveText(
      lang === 'en' ? 'Enter your first name' : 'Podaj imię',
    );
    await context.close();
  }
});

/** Every text the page ever showed, also for a moment, from its first paint. */
async function watchTexts(context: BrowserContext) {
  await context.addInitScript(() => {
    const seen = ((window as unknown as { seenTexts: string[] }).seenTexts = [] as string[]);
    const note = () => {
      if (location.pathname !== '/sign-in') seen.push(document.body?.innerText ?? '', document.title);
    };
    new MutationObserver(note).observe(document, { subtree: true, childList: true, characterData: true });
  });
  // A slow connection: every answer and file comes late.
  await context.route('**/*', async (route) => {
    await new Promise((r) => setTimeout(r, 150));
    await route.continue();
  });
}
/** The main heading is there, and late answers have had time to come. */
async function settled(page: Page) {
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForTimeout(2000);
}
const seenTexts = (page: Page) =>
  page.evaluate(() => (window as unknown as { seenTexts: string[] }).seenTexts.join('\n'));

test('a slow connection shows no Polish text in an English session, also when the choice differs from the browser', async ({
  browser,
  baseURL,
}) => {
  test.setTimeout(90_000);
  for (const [languages, choice] of [
    [['en-US'], undefined],
    [['pl-PL'], 'en'],
  ] as const) {
    const context = await browserIn(browser, baseURL!, [...languages]);
    const email = await register(context, choice);
    await context.clearCookies();
    await watchTexts(context);
    const page = await context.newPage();
    // The sign-in screen speaks the browser's language; what comes after it speaks English.
    await signIn(page, email, languages[0] === 'pl-PL' ? 'pl' : 'en');
    await speaks(page, 'en');
    await settled(page);
    expect(
      polishIn(await seenTexts(page), [...HOME_DATA, email]),
      `after signing in, ${languages[0]}`,
    ).toEqual([]);

    await page.goto('/settings/account');
    await speaks(page, 'en');
    await settled(page);
    const texts = await seenTexts(page);
    expect(texts).toContain(say('en', 'settings.yourAccount'));
    expect(polishIn(texts, [...HOME_DATA, email]), `a new page, ${languages[0]}`).toEqual([]);
    await context.close();
  }
});

const TYPED = ['1234.50', '1234,50', '1,234.50', '1 234,50', '1,234'];

for (const lang of ['pl', 'en'] as const) {
  test(`amounts typed in ${lang} with a comma, a point or thousands are saved as meant`, async ({
    browser,
    baseURL,
  }) => {
    const context = await browserIn(browser, baseURL!, [lang === 'pl' ? 'pl-PL' : 'en-GB']);
    await register(context);
    const page = await context.newPage();
    const next = new Date(Date.now() + 3 * 86_400_000).toISOString().slice(0, 10);
    await page.goto('/bills');
    for (const [i, typed] of TYPED.entries()) {
      await page
        .getByRole('button', { name: say(lang, 'bills.addBill') })
        .first()
        .click();
      const dialog = page.getByRole('dialog');
      await dialog.getByLabel(say(lang, 'common.name')).fill(`Bill ${i}`);
      await dialog.getByRole('textbox', { name: say(lang, 'common.amount') }).fill(typed);
      await dialog.getByLabel(say(lang, 'bills.nextPayment')).fill(next);
      await dialog.getByRole('button', { name: say(lang, 'bills.add') }).click();
      if (typed !== '1,234') {
        await expect(dialog).toBeHidden();
        continue;
      }
      await expect(
        dialog.getByText(lang === 'en' ? /^Is it 1234 or 1\.234\?/ : say('pl', 'ui.twoDecimals')),
      ).toBeVisible();
      await page.keyboard.press('Escape');
    }
    const bills = await (await context.request.get('/api/bills')).json();
    const saved = Object.fromEntries(
      (bills.bills ?? bills).map((b: { name: string; amount: number }) => [b.name, b.amount]),
    );
    expect(saved).toEqual({ 'Bill 0': 1234.5, 'Bill 1': 1234.5, 'Bill 2': 1234.5, 'Bill 3': 1234.5 });
    await context.close();
  });
}

const UNCLEAR = {
  pl: ['1.234', /^Czy chodzi o 1234, czy o 1,234\?/],
  en: ['1,234', /^Is it 1234 or 1\.234\?/],
} as const;

for (const lang of ['pl', 'en'] as const) {
  test(`an amount that reads two ways in ${lang} asks and saves nothing, in an envelope and a filter`, async ({
    browser,
    baseURL,
  }) => {
    const [typed, question] = UNCLEAR[lang];
    const context = await browserIn(browser, baseURL!, [lang === 'pl' ? 'pl-PL' : 'en-GB']);
    await register(context);
    const month = new Date().toISOString().slice(0, 7);
    const made = await context.request.post('/api/envelopes', {
      data: { month, name: 'Hobby', amount: 200 },
    });
    expect(made.ok(), await made.text()).toBe(true);
    const amount = async () => {
      const m = await (await context.request.get(`/api/envelopes?month=${month}`)).json();
      return m.envelopes.find((e: { name: string }) => e.name === 'Hobby').base;
    };
    const page = await context.newPage();
    await page.goto('/envelopes');
    await page.getByRole('button', { name: /^Hobby / }).click();
    const dialog = page.getByRole('dialog');
    const field = dialog.getByRole('textbox', { name: say(lang, 'envelopes.amountOf', { name: 'Hobby' }) });
    await field.fill('');
    await field.pressSequentially(typed);
    await expect(dialog.getByText(question)).toBeVisible();
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    await expect(field).toHaveValue(typed);
    await expect(dialog.getByRole('button', { name: say(lang, 'common.save'), exact: true })).toHaveCount(0);
    expect(await amount()).toBe(200);

    await field.fill('1234');
    await expect(dialog.getByText(question)).toHaveCount(0);
    await dialog.getByRole('button', { name: say(lang, 'common.save'), exact: true }).click();
    await expect.poll(amount).toBe(1234);
    await page.keyboard.press('Escape');

    const day = `${month}-01`;
    expect((await uploadBank(context.request, mbankFile([[day, 'Kino Przykład', '', -64]]))).ok()).toBe(true);
    await page.goto('/transactions');
    await page.getByRole('button', { name: new RegExp(`^${say(lang, 'ui.advancedFilters')}`) }).click();
    await page.getByLabel(say(lang, 'transactions.amountFrom')).fill(typed);
    await expect(page.getByText(question)).toBeVisible();
    await context.close();
  });
}
