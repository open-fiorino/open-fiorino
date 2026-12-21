import { expect, type Page, test } from '@playwright/test';
import { contrasts } from './contrast.helpers';
import { signUp } from './helpers';
import { VIEWS } from './seed';
import { test as onSeeded } from './seeded';

const BAND = 'app-header header';
const person = (page: Page) => page.getByRole('button', { name: /konto i wylogowanie$/ });
const box = async (page: Page, selector: string) =>
  page
    .locator(selector)
    .first()
    .evaluate((e) => {
      const r = e.getBoundingClientRect();
      return { top: r.top, bottom: r.bottom, left: r.left, right: r.right };
    });
const loan = async (page: Page, name: string) =>
  (
    await (
      await page.request.post('/api/loans', {
        data: { name, amount: 420_000, firstDue: '2024-03-15', months: 300, rate: 7, kind: 'equal' },
      })
    ).json()
  ).id as number;

onSeeded(
  'the band has one height and the menu one place on every screen of a computer',
  async ({ page, open }) => {
    test.setTimeout(180_000);
    for (const width of [1440, 1000]) {
      await page.setViewportSize({ width, height: 900 });
      let menu: number | undefined;
      for (const view of VIEWS.filter((v) => !v.startsWith('/start'))) {
        await open(view);
        if (!(await page.locator(BAND).count())) continue;
        const at = `${view} @${width}`;
        expect(await box(page, BAND), at).toMatchObject({ top: 0, bottom: 120, right: width });
        const { top } = await box(page, '.side app-whose');
        expect(top, at).toBe((menu ??= top));
        // The colours begin at the left edge of the window, behind the menu.
        expect(
          await page
            .locator(BAND)
            .evaluate(
              (e) => parseFloat(getComputedStyle(e, '::before').left) + e.getBoundingClientRect().left,
            ),
          at,
        ).toBe(0);
      }
    }
  },
);

test('scrolling moves neither the band nor the menu, and a focused field never hides under it', async ({
  page,
}) => {
  await signUp(page);
  const id = await loan(page, 'Mieszkanie');
  await page.setViewportSize({ width: 1440, height: 700 });
  await page.goto(`/loans/${id}?view=schedule`);
  await expect(page.getByRole('heading', { name: 'Harmonogram rok po roku' })).toBeVisible();
  const places = async () => [
    await box(page, BAND),
    await box(page, '.side .groups'),
    await box(page, 'app-person-menu button'),
  ];
  const before = await places();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  expect(await page.evaluate(() => scrollY)).toBeGreaterThan(300);
  expect(await places()).toEqual(before);

  await page.setViewportSize({ width: 1440, height: 520 });
  await page.goto('/loans/new');
  await page.getByRole('button', { name: 'Więcej szczegółów' }).click();
  await page.evaluate(() => scrollTo(0, document.body.scrollHeight));
  await page.locator('main form :is(input, select, button)').last().focus();
  for (let i = 0; i < 14; i++) {
    await page.keyboard.press('Shift+Tab');
    const top = await page.evaluate(() => {
      const e = document.activeElement!;
      return e.closest('main form') ? e.getBoundingClientRect().top : null;
    });
    if (top !== null) expect(top, `field ${i}`).toBeGreaterThanOrEqual(120);
  }
});

test('the menu of the person opens by mouse and keyboard, leads to the account and signs out', async ({
  page,
}) => {
  await signUp(page);
  await page.goto('/dashboard');
  await person(page).click();
  const account = page.getByRole('link', { name: 'Twoje konto' });
  await expect(account).toBeFocused();
  await expect(page.locator('app-person-menu').getByText('@example.com')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(account).toBeHidden();
  await expect(person(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(person(page)).toHaveAttribute('aria-expanded', 'true');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/settings\/account$/);
  await expect(account).toBeHidden();
  await person(page).click();
  await page.getByRole('button', { name: 'Wyloguj się' }).click();
  await expect(page).toHaveURL(/sign-in/);
});

test('names of 60 letters, a title of two lines and four views fit, and every view can be reached', async ({
  page,
  browser,
}) => {
  await signUp(page);
  for (const width of [1000, 1920]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto('/dashboard');
    expect(await contrasts(browser, page, '.side .brand', 'span, small'), `${width}`).toEqual([]);
    expect(await contrasts(browser, page, 'app-person-menu', 'button'), `${width}`).toEqual([]);
  }
  const long = 'Kredyt hipoteczny na mieszkanie w Krakowie i garaż podziemny';
  expect(long).toHaveLength(60);
  const id = await loan(page, long);
  const name = 'Konstancja Maria Wielkopolska-Konstantynopolitańczykowianecz';
  for (const data of [{ name }, { household: name }])
    expect((await page.request.patch('/api/auth/me', { data })).ok()).toBe(true);
  for (const width of [1000, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await page.goto(`/loans/${id}`);
    await expect(page.getByRole('heading', { level: 1, name: long })).toBeVisible();
    const parts = await page.evaluate(() => {
      const of = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const all = {
        path: of('app-header .path'),
        title: of('app-header h1'),
        strip: of('app-header .strip'),
        acts: of('app-header .acts'),
        person: of('app-person-menu button'),
        brand: of('.side .brand'),
      };
      const names = Object.keys(all) as (keyof typeof all)[];
      const hit = names.flatMap((a, i) =>
        names.slice(i + 1).flatMap((b) => {
          const [p, q] = [all[a], all[b]];
          return p.left < q.right - 0.5 &&
            q.left < p.right - 0.5 &&
            p.top < q.bottom - 0.5 &&
            q.top < p.bottom - 0.5
            ? [`${a}/${b}`]
            : [];
        }),
      );
      const out = names.filter((n) => all[n].top < 0 || all[n].bottom > 120 || all[n].right > innerWidth);
      const h1 = document.querySelector('app-header h1')!;
      return { hit, out, cut: h1.scrollHeight > h1.clientHeight + 2 };
    });
    expect(parts, `${width}`).toEqual({ hit: [], out: [], cut: false });
    await expect(person(page)).toHaveAttribute('title', name);
    await expect(page.locator('.brand small')).toHaveAttribute('title', name);
    const last = page
      .getByRole('navigation', { name: /^Widoki: / })
      .getByRole('link')
      .last();
    await last.focus();
    await expect(last).toBeInViewport({ ratio: 0.95 });
    const strip = await box(page, 'app-header .strip');
    const view = (await last.boundingBox())!;
    expect(view.x + view.width).toBeLessThanOrEqual(strip.right + 1);
    // Words on both ends of the band.
    const words = 'h1, .path a, [appMain], .round, .strip a';
    expect(await contrasts(browser, page, BAND, words), `${width}`).toEqual([]);
  }
});

test('a phone has its header as before, and paper has no band', async ({ page }) => {
  await signUp(page);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/transactions');
  await expect(person(page)).toBeHidden();
  expect((await box(page, BAND)).left).toBe(0);
  expect((await box(page, BAND)).bottom).not.toBe(120);
  await expect(page.locator('app-phone-menu')).toBeVisible();

  await page.setViewportSize({ width: 1280, height: 800 });
  await page.emulateMedia({ media: 'print' });
  const looks = await page
    .locator(BAND)
    .evaluate((e) => [getComputedStyle(e).backgroundImage, getComputedStyle(e, '::before').display]);
  expect(looks).toEqual(['none', 'none']);
  await expect(person(page)).toBeHidden();
});
