import { expect, type Page, test } from '@playwright/test';
import { wordmark, WORDMARK_THIN } from '../apps/web/src/app/ui/drawing/wordmark';
import { signUp } from './helpers';

/** Animations of the logo, running or still to start. */
const running = (page: Page) =>
  page.evaluate(
    () =>
      document
        .getAnimations()
        .filter((a) => ((a.effect as KeyframeEffect).target as Element | null)?.closest('ui-logo')).length,
  );
/** Pieces of the whole name, and how many of them show. */
const pieces = (page: Page) =>
  page
    .locator('ui-logo')
    .first()
    .locator('svg.word path')
    .evaluateAll((all) => ({
      all: all.length,
      seen: all.filter((p) => getComputedStyle(p).visibility === 'visible').length,
    }));
/** The whole name shows, not the circle alone, and the page does not scroll sideways. */
const whole = (page: Page) =>
  page.evaluate(() => {
    const logo = document.querySelector('ui-logo')!;
    const word = logo.querySelector('svg.word')!.getBoundingClientRect();
    return {
      word: word.width > 0 && word.left >= 0 && word.right <= innerWidth,
      mark: getComputedStyle(logo.querySelector('svg.mark')!).display,
      sideways: document.documentElement.scrollWidth > innerWidth,
    };
  });

/** How long the logo is planned to write itself, in ms. Its events come late on a busy machine, the plan does not. */
const planned = (page: Page) => page.evaluate(() => (window as unknown as { logoPlan: number }).logoPlan);

test('the logo writes itself once after the page loads in about 1.2 s, and holds nothing up @phone', async ({
  page,
}) => {
  await page.addInitScript(() => {
    const plan = (e: Event) => {
      if (!(e.target as Element).closest('ui-logo')) return;
      document.removeEventListener('animationstart', plan, true);
      const times = document
        .getAnimations()
        .filter((a) => ((a.effect as KeyframeEffect).target as Element | null)?.closest('ui-logo'))
        .map((a) => a.effect!.getComputedTiming());
      (window as unknown as { logoPlan: number }).logoPlan =
        Math.max(...times.map((t) => Number(t.endTime))) - Math.min(...times.map((t) => t.delay!));
    };
    document.addEventListener('animationstart', plan, true);
  });
  const errors: string[] = [];
  // A visitor is told 401 by the check for a session.
  page.on('console', (m) => m.type() === 'error' && !/401/.test(m.text()) && errors.push(m.text()));
  await page.addInitScript(() =>
    document.addEventListener('securitypolicyviolation', (e) => console.error(`CSP: ${e.violatedDirective}`)),
  );
  await page.goto('/sign-in');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const logo = page.locator('ui-logo').first();
  const place = await logo.boundingBox();
  await expect.poll(() => running(page)).toBeGreaterThan(0);
  expect((await pieces(page)).seen).toBeLessThan((await pieces(page)).all);
  await expect.poll(() => running(page), { intervals: [50] }).toBe(0);
  const took = await planned(page);
  expect(took).toBeGreaterThan(1100);
  expect(took).toBeLessThan(1600);
  const done = await pieces(page);
  expect(done.seen).toBe(done.all);
  expect(done.all).toBeGreaterThan(150);
  expect(await logo.boundingBox()).toEqual(place);

  // Another screen shows it finished, and opening the app anew writes it again.
  await signUp(page);
  await page.evaluate(() => {
    history.pushState(null, '', '/start');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(page).toHaveURL(/start/);
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('ui-logo')).toHaveCount(1);
  // The screen may stay hidden until its data comes; then the logo is there finished, without drawing.
  await expect.poll(async () => (await pieces(page)).seen).toBe(done.all);
  expect(await running(page)).toBe(0);
  await page.goto('/sign-in');
  await expect.poll(() => running(page)).toBeGreaterThan(0);
  expect(errors).toEqual([]);
});

test('with less motion the logo is there whole at once', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('/sign-in');
  await expect(page.locator('ui-logo')).toBeVisible();
  expect(await running(page)).toBe(0);
  const now = await pieces(page);
  expect(now.seen).toBe(now.all);
});

test('the name is read once on sign-in, and the link on the band is found by it', async ({ page }) => {
  await page.goto('/sign-in');
  await expect(page.getByRole('img', { name: 'OpenFiorino' })).toHaveCount(1);
  expect((await page.locator('body').ariaSnapshot()).match(/OpenFiorino/g)).toHaveLength(1);
  await expect.poll(() => running(page)).toBe(0);
  await signUp(page);
  await page.goto('/dashboard');
  const brand = page.locator('.corner').getByRole('link');
  await expect(brand).toHaveAccessibleName('OpenFiorino');
  // The name comes from the logo alone: no text beside it is read after it.
  expect(await brand.innerText()).toBe('');
  await expect(page.getByRole('link', { name: /OpenFiorino/ })).toHaveCount(1);
  await expect(brand.locator('ui-logo')).toBeVisible();
  await page.getByRole('link', { name: 'Budżet', exact: true }).first().click();
  await expect(page).toHaveURL(/budget/);
  await expect.poll(() => running(page)).toBe(0);
});

test('on the band the logo stands alone in the middle of its room, at one place in every state of the menu', async ({
  page,
}) => {
  await signUp(page);
  const home = 'Dom Oli nad jeziorem';
  expect((await page.request.patch('/api/auth/me', { data: { household: home } })).ok()).toBe(true);
  await page.goto('/dashboard');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const corner = page.locator('.corner');
  await expect(corner).not.toContainText(home);
  const capital = wordmark(40 < WORDMARK_THIN, 'white').pieces.map((p) => p.capital);
  const places: number[][] = [];
  for (let state = 0; state < 3; state++) {
    const at = await corner.evaluate((c, capital) => {
      const of = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const [icon, logo, title] = [of('.corner .size'), of('.corner ui-logo'), of('app-header h1')];
      const word = c.querySelector('svg.word')!.getBoundingClientRect();
      const caps = [...c.querySelectorAll('svg.word path')]
        .filter((_, i) => capital[i])
        .map((p) => p.getBoundingClientRect());
      return {
        logo: [logo.left, logo.top, logo.width, logo.height],
        room: [icon.right, c.getBoundingClientRect().right],
        middle: (logo.left + logo.right) / 2,
        capitals: (Math.min(...caps.map((r) => r.top)) + Math.max(...caps.map((r) => r.bottom))) / 2,
        band: of('.corner').height / 2,
        whole:
          getComputedStyle(c.querySelector('svg.mark')!).display === 'none' &&
          word.left >= logo.left - 0.5 &&
          word.right <= logo.right + 0.5,
        apart: icon.right < logo.left && logo.right < title.left && logo.top >= 0 && logo.bottom <= 64,
      };
    }, capital);
    expect(at).toMatchObject({ whole: true, apart: true, band: 32 });
    expect(at.room[1]).toBe(248);
    expect(Math.abs(at.middle - (at.room[0]! + at.room[1]!) / 2)).toBeLessThanOrEqual(1);
    expect(Math.abs(at.capitals - at.band)).toBeLessThanOrEqual(1);
    places.push(at.logo);
    await page.locator('.corner .size').click();
  }
  expect(places[1]).toEqual(places[0]);
  expect(places[2]).toEqual(places[0]);

  await page.goto('/household');
  await expect(page.getByRole('main')).toContainText(home);
  await expect(corner).not.toContainText(home);
});

test('sign-in and the first run show the whole logo on a phone of 320 and 360 px @phone', async ({
  page,
}) => {
  for (const width of [320, 360]) {
    await page.setViewportSize({ width, height: 700 });
    await page.context().clearCookies();
    await page.goto('/sign-in');
    await expect(page.getByRole('img', { name: 'OpenFiorino' })).toBeVisible();
    expect(await whole(page)).toEqual({ word: true, mark: 'none', sideways: false });
    await signUp(page);
    await page.goto('/start');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await whole(page)).toEqual({ word: true, mark: 'none', sideways: false });
  }
});

test('where the whole name does not fit, the circle stands alone', async ({ page }) => {
  await page.goto('/sign-in');
  const logo = page.locator('ui-logo');
  await logo.evaluate((l) => ((l as HTMLElement).style.maxWidth = '120px'));
  await expect(logo.locator('svg.word')).toBeHidden();
  await expect(logo.locator('svg.mark')).toBeVisible();
  expect((await logo.boundingBox())!.width).toBeLessThanOrEqual(120);
});

test('icons of the browser tab and of the phone are there, with their types', async ({ page, request }) => {
  await page.goto('/sign-in');
  const links = await page
    .locator('head link')
    .evaluateAll((all) =>
      all
        .filter((l) => /icon|manifest/.test((l as HTMLLinkElement).rel))
        .map((l) => (l as HTMLLinkElement).href),
    );
  expect(links).toHaveLength(4);
  const types: Record<string, string> = {
    svg: 'image/svg+xml',
    png: 'image/png',
    webmanifest: 'application/manifest+json',
  };
  const check = async (url: string) => {
    const r = await request.get(url);
    expect(r.status(), url).toBe(200);
    expect(r.headers()['content-type'], url).toContain(types[url.split('.').at(-1)!]);
    return r;
  };
  for (const url of links) await check(url);
  const manifest = await (await check('/manifest.webmanifest')).json();
  expect(manifest).toMatchObject({ name: 'OpenFiorino', short_name: 'OpenFiorino' });
  for (const icon of manifest.icons) await check(`/${icon.src}`);
  // Nothing of the old ring is left.
  expect(await (await request.get('/favicon.svg')).text()).not.toContain('linearGradient');
});
