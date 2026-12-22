import { expect, type Page, test } from '@playwright/test';
import { signUp } from './helpers';
import { SCREENS, viewAt } from './seed';
import { test as onSeeded } from './seeded';

/** Answers come after 0.15 to 1.2 s, each address always after the same time, so they land one by one. */
async function slowly(page: Page) {
  await page.route('**/api/**', async (route) => {
    const url = new URL(route.request().url());
    const n = [...(url.pathname + url.search)].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 1051, 7);
    await new Promise((done) => setTimeout(done, 150 + n));
    await route.continue().catch(() => undefined);
  });
}
/** Sum of layout shifts since the page began to load, with what moved. */
const watch = (page: Page) =>
  page.addInitScript(() => {
    const seen: { value: number; what: string }[] = [];
    Object.assign(window, { shifts: seen });
    new PerformanceObserver((list) => {
      for (const e of list.getEntries() as (PerformanceEntry & {
        value: number;
        sources: { node: Node | null }[];
      })[])
        seen.push({
          value: e.value,
          what: e.sources
            .map(({ node }) =>
              node instanceof Element ? `${node.tagName}.${node.className}` : String(node?.nodeName),
            )
            .slice(0, 3)
            .join(', '),
        });
    }).observe({ type: 'layout-shift', buffered: true });
  });

async function steady(page: Page) {
  await page.waitForLoadState('networkidle');
  await page.waitForTimeout(300);
  const shifts = await page.evaluate(
    () => (window as unknown as { shifts: { value: number; what: string }[] }).shifts,
  );
  const sum = shifts.reduce((s, x) => s + x.value, 0);
  expect(sum, shifts.map((x) => `${x.value.toFixed(3)} ${x.what}`).join('\n')).toBeLessThanOrEqual(0.1);
}

for (const [width, height] of [
  [390, 844],
  [1280, 900],
] as const)
  for (const view of SCREENS)
    onSeeded(`${view} does not move while slow answers come, at ${width} px`, async ({ page, home }) => {
      await page.setViewportSize({ width, height });
      await slowly(page);
      await watch(page);
      await page.goto(viewAt(view, home.ids));
      await steady(page);
    });

test('an invitation does not move while slow answers come', async ({ browser, page }) => {
  await signUp(page);
  const { token } = await (
    await page.request.post('/api/household/invites', {
      data: { email: `${crypto.randomUUID()}@example.com`, role: 'viewer' },
    })
  ).json();
  const guest = await (await browser.newContext()).newPage();
  await guest.setViewportSize({ width: 390, height: 844 });
  await slowly(guest);
  await watch(guest);
  await guest.goto(`/invite/${token}`);
  await steady(guest);
  await expect(guest.getByRole('heading', { level: 1 })).toBeVisible();
});

test('the menu is whole at once after a refresh, and nobody sees the one of somebody else', async ({
  page,
}) => {
  const { email } = await signUp(page);
  await page.request.patch('/api/layout/features', { data: { reports: true, loans: false } });
  const nav = page.getByRole('navigation', { name: 'Główna nawigacja' });
  const entries = () => nav.locator('.groups a').allInnerTexts();
  await page.goto('/settings');
  await expect(nav.getByRole('link', { name: 'Raporty' })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Kredyty' })).toHaveCount(0);
  const before = await entries();

  // The answer about the menu never comes, and it is whole all the same.
  await page.route('**/api/layout', () => undefined);
  await page.reload();
  await expect(nav.getByRole('link', { name: 'Raporty' })).toBeVisible();
  expect(await entries()).toEqual(before);

  await page.unroute('**/api/layout');
  await page.getByRole('button', { name: /konto i wylogowanie$/ }).click();
  await page.getByRole('button', { name: 'Wyloguj się' }).click();
  await expect(page).toHaveURL(/sign-in/);
  expect(await page.evaluate(() => localStorage.getItem('openfiorino.menu'))).toBeNull();

  // Somebody else in the same browser, also when the first person did not sign out.
  const as = async (who: string) =>
    page.request.post('/api/auth/login', { data: { email: who, password: 'correct-horse' } });
  await as(email);
  await page.goto('/settings');
  await expect(nav.getByRole('link', { name: 'Raporty' })).toBeVisible();
  await page.context().clearCookies();
  await signUp(page);
  await page.route('**/api/layout', () => undefined);
  await page.goto('/settings');
  await expect(page.getByRole('button', { name: /konto i wylogowanie$/ })).toBeVisible();
  await expect(nav.getByRole('link', { name: 'Raporty' })).toHaveCount(0);
});
