import { expect, type Page, test } from '@playwright/test';
import { noSidewaysScroll, signUp } from './helpers';
import { focusFlaws } from './flaws';
import { ownServer } from './own-server';

const heading = (page: Page, name: string) => page.getByRole('heading', { name, exact: true });
/** The last three are addresses of a page that is gone. */
const DOORS = ['/', '/welcome', '/welcome#security', '/witaj'];

test('the front door leads a visitor to signing in, and to a new account where the server takes them @phone', async ({
  page,
}) => {
  for (const open of [true, false]) {
    await page.route('**/api/auth/signup', (r) =>
      r.fulfill({ json: { open, first: false, methods: [{ name: 'password' }] } }),
    );
    for (const door of [...DOORS, '/sign-in?account=new']) {
      // A change of the part after # alone would not load the page again.
      await page.goto('about:blank');
      await page.goto(door);
      await expect(page).toHaveURL(door.includes('?') ? /\/sign-in\?account=new$/ : /\/sign-in(#\w+)?$/);
      await expect(heading(page, 'Zaloguj się')).toBeVisible();
      await expect(page.getByLabel('Imię')).toHaveCount(0);
      await expect(page.getByText('Nowe konto', { exact: true })).toHaveCount(open ? 1 : 0);
    }
    if (open) {
      await page.getByText('Nowe konto', { exact: true }).click();
      await expect(heading(page, 'Załóż konto')).toBeVisible();
      await expect(page.getByLabel('Imię')).toBeVisible();
      await noSidewaysScroll(page);
    }
    await page.unroute('**/api/auth/signup');
  }
});

test('the front door leads a signed-in person to the dashboard', async ({ page }) => {
  await signUp(page);
  for (const door of DOORS) {
    await page.goto('about:blank');
    await page.goto(door);
    await expect(page).toHaveURL(/\/dashboard(#\w+)?$/);
  }
});

test('on an empty server the form of the first account opens by itself, and then no more', async ({
  browser,
}) => {
  const server = await ownServer('entry', { SIGNUP: 'first' });
  try {
    const page = await (await browser.newContext({ baseURL: server.baseURL })).newPage();
    await page.goto('/');
    await expect(heading(page, 'Załóż konto')).toBeVisible();
    await page.getByLabel('Imię').fill('Ola');
    await page.getByLabel('E-mail').fill('ola@example.com');
    await page.getByLabel('Hasło').fill('correct-horse');
    await page.getByRole('button', { name: 'Załóż konto' }).click();
    await expect(page).toHaveURL(/\/start$/);

    const next = await (await browser.newContext({ baseURL: server.baseURL })).newPage();
    await next.goto('/');
    await expect(heading(next, 'Zaloguj się')).toBeVisible();
    await expect(next.getByText('Nowe konto', { exact: true })).toHaveCount(0);
  } finally {
    await server.stop();
  }
});

test('sign-in has no neon strip on a phone and only the drawing beside the form on a computer @phone', async ({
  page,
}) => {
  await page.goto('/sign-in');
  await expect(heading(page, 'Zaloguj się')).toBeVisible();
  const aside = page.locator('app-auth-page aside');
  if (page.viewportSize()!.width < 860) {
    await expect(aside).toBeHidden();
    const brand = (await page.locator('app-auth-page ui-logo').boundingBox())!;
    expect(brand.y).toBeLessThan(40);
  } else {
    await expect(aside.locator('ui-picture')).toBeVisible();
    expect((await aside.innerText()).trim()).toBe('');
  }
  const email = page.getByLabel('E-mail');
  for (let i = 0; i < 5 && !(await email.evaluate((e) => e === document.activeElement)); i++)
    await page.keyboard.press('Tab');
  await expect(email).toBeFocused();
  expect(await email.evaluate((e) => getComputedStyle(e).boxShadow)).not.toBe('none');
  expect(await page.evaluate(focusFlaws)).toEqual([]);
});
