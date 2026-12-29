import { expect, type Page } from '@playwright/test';
import { signUp } from './helpers';
import { seed } from './seed';
import { onDay } from './on-day';

/** The story is told on 2026-12-21. */
const test = onDay('2026-12-21');

test.use({ viewport: { width: 390, height: 844 } });

const bar = (page: Page) => page.getByRole('navigation', { name: 'Nawigacja', exact: true });
const place = (page: Page, name: string) => bar(page).getByRole('link', { name });
const sheet = (page: Page) => page.getByRole('dialog');
const ON = {
  saving: true,
  investing: true,
  loans: true,
  reports: true,
  tax: true,
  business: true,
};

test('a pillar opens the screen left in it, tapped again it lists its screens', async ({ page }) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: ON });
  await page.goto('/dashboard');
  await expect(place(page, 'Pulpit')).toHaveAttribute('aria-current', 'true');
  await place(page, 'Inwestowanie').click();
  await expect(page).toHaveURL(/\/investments$/);

  await place(page, 'Inwestowanie').click();
  await expect(sheet(page).getByRole('heading', { level: 2 })).toHaveText('Inwestowanie');
  await expect(sheet(page).getByRole('link', { name: 'Przegląd' })).toHaveAttribute('aria-current', 'page');
  await sheet(page).getByRole('link', { name: 'Wyniki' }).click();
  await expect(page).toHaveURL(/\/investments\/results$/);
  await expect(sheet(page)).toBeHidden();

  await place(page, 'Oszczędzanie').click();
  await expect(page).toHaveURL(/\/accounts$/);
  // The name of the pillar above the title does the same.
  await page.getByRole('main').getByRole('button', { name: 'Oszczędzanie' }).click();
  await sheet(page).getByRole('link', { name: 'Transakcje' }).click();
  await expect(page).toHaveURL(/\/transactions$/);

  await bar(page).getByRole('button', { name: 'Więcej' }).click();
  await sheet(page).getByRole('link', { name: 'Raporty' }).click();
  await expect(page).toHaveURL(/\/reports$/);
  await expect(bar(page).locator('[aria-current]')).toHaveCount(0);
  await place(page, 'Oszczędzanie').click();
  await expect(page).toHaveURL(/\/transactions$/);
  await place(page, 'Inwestowanie').click();
  await expect(page).toHaveURL(/\/investments\/results$/);
  await page.reload();
  await place(page, 'Oszczędzanie').click();
  await expect(page).toHaveURL(/\/transactions$/);

  // Another person on the same device starts from the first screens.
  await signUp(page);
  await page.goto('/dashboard');
  await place(page, 'Oszczędzanie').click();
  await expect(page).toHaveURL(/\/accounts$/);
});

test('every screen of the computer menu is at most two taps away from any other', async ({ page }) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: ON });
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('/dashboard');
  const side = page.getByRole('navigation', { name: 'Główna nawigacja' });
  const hrefs = (links: string[]) => [...new Set(links.map((l) => l.split('?')[0]!))].sort();
  const paths = (scope: ReturnType<typeof sheet>) =>
    scope.getByRole('link').evaluateAll((all) => all.map((a) => a.getAttribute('href')!));
  // Every pillar unfolded in turn, and what is behind the name of the person.
  const seen: string[] = [];
  for (const pillar of ['Oszczędzanie', 'Inwestowanie', 'Zobowiązania']) {
    await side.locator('.head').filter({ hasText: pillar }).click();
    await expect(side.locator('section.open .head')).toHaveText(pillar);
    seen.push(
      ...(await side
        .locator('.groups a:not(.head, .tree a)')
        .evaluateAll((all) => all.map((a) => a.getAttribute('href')!))),
    );
  }
  await expect(side.getByRole('link', { name: 'Firmy' })).toBeVisible();
  seen.push(
    ...(await page
      .locator('app-person-menu [popover] a')
      .evaluateAll((all) => all.map((a) => a.getAttribute('href')!))),
  );
  const wanted = hrefs(seen).filter((p) => p !== '/' && p !== '/dashboard');

  await page.setViewportSize({ width: 390, height: 844 });
  for (const from of ['/dashboard', '/transactions', '/loans']) {
    await page.goto(from);
    const found: string[] = [];
    for (const tap of [
      bar(page).locator('[aria-current]'),
      bar(page).getByRole('button', { name: 'Więcej' }),
    ]) {
      await tap.click();
      await expect(sheet(page).getByRole('link').first()).toBeVisible();
      found.push(...(await paths(sheet(page))));
      await page.keyboard.press('Escape');
    }
    // A phone lists the views of a screen too.
    expect(
      wanted.filter((p) => !hrefs(found).includes(p)),
      from,
    ).toEqual([]);
  }
});

test('names in the bar are never cut; without room only the open place keeps its name', async ({ page }) => {
  await signUp(page);
  await page.goto('/budget');
  const look = async (width: number, size = 16) => {
    await page.setViewportSize({ width, height: 800 });
    await page.addStyleTag({ content: `html { font-size: ${size}px !important; }` });
    await page.waitForTimeout(120);
    return bar(page).evaluate((nav) => ({
      named: [...nav.querySelectorAll<HTMLElement>('.name')].filter((n) => n.offsetWidth > 1).length,
      cut: [...nav.querySelectorAll<HTMLElement>('.name')].filter(
        (n) => n.offsetWidth > 1 && n.scrollWidth > n.clientWidth,
      ).length,
      over: nav.getBoundingClientRect().right > innerWidth,
    }));
  };
  for (const width of [344, 360, 390, 430])
    expect(await look(width), `@${width}`).toEqual({ named: 4, cut: 0, over: false });
  expect(await look(320)).toEqual({ named: 1, cut: 0, over: false });
  expect(await look(390, 32)).toEqual({ named: 1, cut: 0, over: false });
  // The others keep their names for screen readers.
  await expect(place(page, 'Zobowiązania')).toHaveCount(1);
});

test('the open pillar is marked on every screen of it, also on details', async ({ page }) => {
  const [loan, ...more] = await seed(page);
  await page.request.patch('/api/layout/features', { data: ON });
  const share = more.find((v) => /assets\/\d+$/.test(v))!;
  for (const [url, name] of [
    [loan, 'Zobowiązania'],
    [`${loan}/edit`, 'Zobowiązania'],
    ['/businesses', 'Zobowiązania'],
    [share, 'Inwestowanie'],
    ['/tax', 'Inwestowanie'],
    ['/savings/50-30-20', 'Oszczędzanie'],
  ] as const) {
    await page.goto(url);
    await expect(bar(page).locator('[aria-current]'), url).toHaveAccessibleName(new RegExp(`^${name}`));
  }
});

test('a pillar switched off leaves the bar, and reminders stand by the pillar they are about', async ({
  page,
}) => {
  await signUp(page);
  await page.clock.setFixedTime(new Date('2026-12-21T10:00:00'));
  await page.request.post('/api/bills', {
    data: { name: 'Prąd', amount: 120.5, cycle: 'monthly', anchor: '2026-12-23', accountId: null },
  });
  await page.goto('/budget');
  await expect(place(page, 'Oszczędzanie').getByTestId('bar-reminders')).toContainText('1');
  await expect(page.getByTestId('bar-reminders').filter({ visible: true })).toHaveCount(1);
  await page.getByRole('main').getByRole('button', { name: 'Oszczędzanie' }).click();
  await sheet(page).getByRole('button', { name: 'Pokaż 1 przypomnienie' }).click();
  await expect(page.getByRole('dialog', { name: 'Przypomnienia' })).toContainText('Prąd');
  await page.keyboard.press('Escape');
  await expect(page.getByTestId('bar-reminders').filter({ visible: true })).toHaveCount(1);

  await page.request.patch('/api/layout/features', { data: { investing: false, loans: false } });
  await page.goto('/budget');
  await expect(bar(page).getByRole('link')).toHaveCount(2);
  const [left, right] = await bar(page).evaluate((nav) => {
    const boxes = [...nav.children].map((c) => c.getBoundingClientRect());
    return [boxes[0]!.left, innerWidth - boxes.at(-1)!.right];
  });
  expect(Math.abs(left! - right!)).toBeLessThan(2);
});
