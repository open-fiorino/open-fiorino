import { expect, type Page, test } from '@playwright/test';
import { contrasts } from './contrast.helpers';
import { joinHousehold, signUp, viewLink } from './helpers';
import { SCREENS } from './seed';
import { test as onSeeded } from './seeded';

const menu = (page: Page) => page.getByRole('navigation', { name: 'Główna nawigacja' });
const size = (page: Page) => page.locator('app-shell .size');
const head = (page: Page, name: string) => menu(page).locator('.head').filter({ hasText: name });
const person = (page: Page) => page.getByRole('button', { name: /konto i ustawienia$/ });
const at = async (page: Page, selector: string) =>
  page.locator(selector).evaluateAll((all) =>
    all.map((e) => {
      const r = e.getBoundingClientRect();
      return `${Math.round(r.x + r.width / 2)},${Math.round(r.y + r.height / 2)}`;
    }),
  );
/** Centres of every icon of the menu, the faces of the person too. */
const icons = (page: Page) => at(page, '#menu :is(.groups a > ui-icon:first-child, .me ui-avatar)');
const STATE = 'openfiorino.menu-state';

test.beforeEach(async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
});

test('the icon goes through the three states at one place, and the state survives a reload without a jump', async ({
  page,
}) => {
  await signUp(page);
  await page.goto('/budget');
  await expect(menu(page)).toBeVisible();
  const where = await size(page).boundingBox();
  const width = () => menu(page).evaluate((e) => e.getBoundingClientRect().width);
  const title = () => page.locator('app-header h1').evaluate((e) => e.getBoundingClientRect().x);
  const start = await title();
  expect(await width()).toBe(248);
  for (const [name, next, wide] of [
    ['Zostaw same ikony', 'Schowaj menu', 70],
    ['Schowaj menu', 'Pokaż całe menu', 0],
    ['Pokaż całe menu', 'Zostaw same ikony', 248],
  ] as const) {
    await expect(size(page)).toHaveAccessibleName(name);
    await size(page).click();
    await expect(size(page)).toHaveAccessibleName(next);
    expect(await size(page).boundingBox()).toEqual(where);
    expect(await title()).toBe(start);
    if (wide) expect(await width()).toBe(wide);
    else await expect(menu(page)).toBeHidden();
  }

  await size(page).click();
  // Every frame from the first one has the menu of icons.
  await page.addInitScript(() => {
    const seen: number[] = [];
    (window as unknown as { widths: number[] }).widths = seen;
    const look = () => {
      const side = document.querySelector('app-shell nav#menu');
      if (side) seen.push(side.getBoundingClientRect().width);
      if (seen.length < 20) requestAnimationFrame(look);
    };
    requestAnimationFrame(look);
  });
  await page.reload();
  await expect(size(page)).toHaveAccessibleName('Schowaj menu');
  await page.waitForFunction(() => (window as unknown as { widths: number[] }).widths.length >= 20);
  const widths = await page.evaluate(() => (window as unknown as { widths: number[] }).widths);
  expect(new Set(widths)).toEqual(new Set([70]));
  expect(await page.evaluate((key) => localStorage.getItem(key), STATE)).toBe('icons');
});

test('every icon of the menu has the same place with names and without them; names show on pointing and on focus', async ({
  page,
}) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { saving: true, investing: true, loans: true } });
  await page.goto('/investments/assets?view=map');
  await expect(menu(page).locator('.tree')).toBeVisible();
  const full = await icons(page);
  expect(full.length).toBeGreaterThan(8);
  await size(page).click();
  await expect(size(page)).toHaveAccessibleName('Schowaj menu');
  expect(await icons(page)).toEqual(full);
  // The tree keeps its lines and a dot for each view.
  await expect(menu(page).locator('.tree u')).toHaveCount(3);
  await expect(menu(page).locator('.tree u').first()).toBeVisible();

  const tip = page.locator('app-shell .tip');
  await menu(page).getByRole('link', { name: 'Operacje' }).hover();
  await expect(tip).toHaveText('Operacje');
  await page.mouse.move(800, 400);
  await expect(tip).toHaveCount(0);
  await menu(page).getByRole('link', { name: 'Koszty' }).focus();
  await expect(tip).toHaveText('Koszty');
  await expect(menu(page).getByRole('link', { name: 'Koszty' })).toBeInViewport();
});

onSeeded(
  'on every screen only its pillar is unfolded, one entry is open, and only a loan has a switch of views',
  async ({ page, open }) => {
    test.setTimeout(240_000);
    await page.setViewportSize({ width: 1280, height: 800 });
    for (const view of SCREENS.filter((v) => v !== '/start')) {
      await open(view);
      if (!(await menu(page).count())) continue;
      const path = new URL(page.url()).pathname;
      const pillar = await page.locator('main').getAttribute('data-pillar');
      const unfolded = menu(page).locator('section.pillar.open');
      await expect(unfolded, view).toHaveCount(1);
      if (pillar) await expect(unfolded, view).toHaveAttribute('data-pillar', pillar);
      await expect(
        menu(page).locator('section.pillar:not(.open) > :not(.line:has(> .head))'),
        view,
      ).toHaveCount(0);
      const places = await page
        .locator('#menu a[href]:not(.head)')
        .evaluateAll((all) => all.map((a) => new URL((a as HTMLAnchorElement).href).pathname));
      const known = places.some((p) => p !== '/' && (path === p || path.startsWith(`${p}/`)));
      await expect(page.locator('#menu [aria-current=page]'), view).toHaveCount(known ? 1 : 0);
      const loan = /^\/loans\/\d+$/.test(path);
      await expect(page.locator('app-header .strip'), view).toHaveCount(loan ? 1 : 0);
    }
  },
);

test('a folded pillar opens its first screen and then the one left in it; outside the pillars the last stays open', async ({
  page,
}) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { saving: true, investing: true, loans: true } });
  await page.goto('/dashboard');
  // On the first visit the first pillar that is on.
  await expect(head(page, 'Oszczędzanie')).toHaveAttribute('aria-expanded', 'true');
  await expect(head(page, 'Inwestowanie')).toHaveAttribute('aria-expanded', 'false');
  await head(page, 'Inwestowanie').click();
  await expect(page).toHaveURL(/\/investments$/);
  await expect(head(page, 'Inwestowanie')).toHaveAttribute('aria-expanded', 'true');
  await expect(head(page, 'Oszczędzanie')).toHaveAttribute('aria-expanded', 'false');
  await menu(page).getByRole('link', { name: 'Operacje' }).click();
  await expect(page).toHaveURL(/\/investments\/operations$/);
  await head(page, 'Oszczędzanie').click();
  await expect(page).toHaveURL(/\/accounts$/);
  await head(page, 'Inwestowanie').click();
  await expect(page).toHaveURL(/\/investments\/operations$/);
  await menu(page).getByRole('link', { name: 'Pulpit' }).click();
  await expect(page).toHaveURL(/\/dashboard$/);
  await expect(head(page, 'Inwestowanie')).toHaveAttribute('aria-expanded', 'true');
  await page.reload();
  await expect(head(page, 'Inwestowanie')).toHaveAttribute('aria-expanded', 'true');
});

test('each nested entry keeps the month or the year, names its view on the band, and the tree folds after leaving', async ({
  page,
}) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { saving: true, investing: true, loans: true } });
  await page.goto('/budget?month=2026-10');
  const budget = menu(page).getByRole('list', { name: 'Widoki: Budżet' });
  await expect(budget.getByRole('link')).toHaveText(['Miesiąc', 'Wydatki']);
  await expect(budget.getByRole('link', { name: 'Miesiąc' })).toHaveAttribute('aria-current', 'page');
  await budget.getByRole('link', { name: 'Wydatki' }).click();
  await expect(page).toHaveURL(/\/budget\/spending\?month=2026-10$/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Budżet / Wydatki');
  await expect(budget.getByRole('link', { name: 'Wydatki' })).toHaveAttribute('aria-current', 'page');
  await expect(menu(page).getByRole('link', { name: 'Budżet', exact: true })).not.toHaveAttribute(
    'aria-current',
  );

  await page.goto('/investments/results?year=2025');
  await viewLink(page, 'Sprzedane').click();
  await expect(page).toHaveURL(/\/investments\/results\?.*view=sold/);
  await expect(page).toHaveURL(/year=2025/);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Wyniki / Sprzedane');
  // A view of the same screen leaves the focus where it was.
  await viewLink(page, 'Zysk i strata').focus();
  await page.keyboard.press('Enter');
  await expect(page).not.toHaveURL(/view=sold/);
  await expect(viewLink(page, 'Zysk i strata')).toBeFocused();

  await menu(page).getByRole('link', { name: 'Operacje' }).click();
  await expect(page).toHaveURL(/\/investments\/operations$/);
  await expect(menu(page).locator('.tree')).toHaveCount(0);
});

test('with one pillar off or only one on, nothing empty or folded without use is left', async ({ page }) => {
  await signUp(page);
  for (const [features, pillars] of [
    [{ saving: true, investing: true, loans: false }, ['Oszczędzanie', 'Inwestowanie']],
    [{ saving: false, investing: true, loans: false }, ['Inwestowanie']],
  ] as const) {
    await page.request.patch('/api/layout/features', { data: features });
    await page.goto('/dashboard');
    await expect(menu(page).locator('.head')).toHaveText([...pillars]);
    await expect(menu(page).locator('section.pillar.open .head')).toHaveText(pillars[0]);
    for (const part of await menu(page).locator('section, .plain').all())
      await expect(part.getByRole('link').first()).toBeVisible();
    if (pillars.length === 1) await expect(menu(page).locator('.fold')).toHaveCount(0);
  }
});

test('the keyboard reaches the icon, the pillars, the tree and the person, with names in every state', async ({
  page,
}) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { saving: true, investing: true, loans: true } });
  await page.goto('/budget');
  await page.locator('app-shell .skip').focus();
  await page.keyboard.press('Tab');
  await expect(size(page)).toBeFocused();
  for (const state of ['full', 'icons'] as const) {
    if (state === 'icons') {
      await page.keyboard.press('Enter');
      await expect(size(page)).toBeFocused();
    }
    for (const name of ['Pulpit', 'Budżet', 'Miesiąc', 'Wydatki', 'Inwestowanie', 'Zobowiązania', 'Import'])
      await expect(menu(page).getByRole('link', { name, exact: true }), `${name} ${state}`).toHaveCount(1);
    await expect(person(page)).toBeVisible();
  }
  await page.keyboard.press('Enter');
  await expect(size(page)).toBeFocused();
  await expect(menu(page)).toBeHidden();
  await page.keyboard.press('Enter');
  await expect(size(page)).toBeFocused();
  await expect(size(page)).toHaveAccessibleName('Zostaw same ikony');

  await menu(page).getByRole('link', { name: 'Wydatki' }).focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/budget\/spending$/);
  await head(page, 'Inwestowanie').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/investments$/);

  await person(page).focus();
  await page.keyboard.press('Enter');
  const account = page.getByRole('link', { name: 'Twoje konto' });
  await expect(account).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(account).toBeHidden();
  await expect(person(page)).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/settings\/account$/);
  await expect(person(page)).toHaveClass(/\bon\b/);
});

test('the person has the account, Domownicy, Odznaki, the settings and signing out; an adult opens the invitation from Domownicy', async ({
  page,
  browser,
}) => {
  await signUp(page);
  await page.goto('/dashboard');
  await person(page).click();
  const popup = page.locator('app-person-menu [popover]');
  await expect(popup.locator('a, button')).toHaveText([
    'Twoje konto',
    'Domownicy',
    'Odznaki',
    'Ustawienia aplikacji',
    'Wyloguj się',
  ]);
  await popup.getByRole('link', { name: 'Domownicy' }).click();
  await expect(page).toHaveURL(/\/household$/);
  await expect(page.locator('#menu [aria-current=page]')).toHaveCount(1);
  await page.locator('app-header').getByRole('link', { name: 'Co pokazuje zaproszenie' }).click();
  await expect(page).toHaveURL(/\/badges\/invitation$/);
  await expect(page.getByRole('heading', { level: 1, name: 'Co pokazuje zaproszenie' })).toBeVisible();
  await page.keyboard.press('Control+k');
  await page.getByRole('combobox', { name: /Ekran, transakcja/ }).fill('zaproszenie');
  await expect(page.getByRole('option', { name: /Co pokazuje zaproszenie/ })).toBeVisible();
  await page.keyboard.press('Escape');
  await person(page).click();
  await popup.getByRole('button', { name: 'Wyloguj się' }).click();
  await expect(page).toHaveURL(/sign-in/);

  const owner = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await signUp(owner);
  const household = (await (await owner.request.get('/api/auth/me')).json()).householdId as number;
  const child = await browser.newPage({ viewport: { width: 1280, height: 800 } });
  await signUp(child);
  await joinHousehold(child, household, 'child');
  await child.goto('/household');
  await expect(child.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(child.getByRole('link', { name: 'Co pokazuje zaproszenie' })).toHaveCount(0);
  await child.keyboard.press('Control+k');
  await child.getByRole('combobox', { name: /Ekran, transakcja/ }).fill('zaproszenie');
  await expect(child.getByRole('option', { name: /Co pokazuje zaproszenie/ })).toHaveCount(0);
  await owner.close();
  await child.close();
});

test('a phone lists the views under their screen, and the switch on the screen works @phone', async ({
  page,
}) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { saving: true } });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/budget');
  await page.locator('app-header .path button').click();
  const sheet = page.getByRole('dialog', { name: 'Oszczędzanie' });
  const sub = sheet.getByRole('link', { name: 'Wydatki' });
  await expect(sub).toBeVisible();
  const inset = (name: string) =>
    sheet
      .getByRole('link', { name, exact: true })
      .evaluate((e) => parseFloat(getComputedStyle(e).paddingLeft));
  expect(await inset('Wydatki')).toBeGreaterThan(await inset('Budżet'));
  await sub.click();
  await expect(page).toHaveURL(/\/budget\/spending$/);
  await viewLink(page, 'Miesiąc').click();
  await expect(page).toHaveURL(/\/budget$/);
  await expect(page.locator('app-header .strip')).toBeVisible();
  await expect(menu(page)).toBeHidden();
});

test('words of the menu stand out at 4.5:1 in both languages and with text twice as large', async ({
  page,
  browser,
}) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { saving: true, investing: true, loans: true } });
  const words = 'a, .me, small, em';
  for (const language of ['pl', 'en']) {
    await page.request.patch('/api/auth/me', { data: { language } });
    for (const large of [false, true]) {
      // Tall enough that no word stands half under the person.
      await page.setViewportSize({ width: 1280, height: large ? 1600 : 800 });
      await page.goto('/budget/spending');
      await expect(page.locator('#menu .tree')).toBeVisible();
      if (large) await page.addStyleTag({ content: 'html { font-size: 200% }' });
      expect(await contrasts(browser, page, '#menu', words), `${language} ${large}`).toEqual([]);
    }
  }
});

onSeeded(
  'with a mouse at 1280 x 800 Saving and Debts need no scrolling, and the open entry of Investing is in sight',
  async ({ page, open }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    const groups = page.locator('#menu .groups');
    for (const view of ['/budget/spending', '/accounts', '/bills/regular', '/loans']) {
      await open(view);
      expect(await groups.evaluate((e) => e.scrollHeight <= e.clientHeight), view).toBe(true);
    }
    for (const view of [
      '/investments',
      '/investments/assets?view=mix',
      '/investments/results?view=sold',
      '/investments/accounts',
    ]) {
      await open(view);
      const on = groups.locator('[aria-current=page]');
      await expect(on, view).toHaveCount(1);
      const [a, b] = [(await on.boundingBox())!, (await groups.boundingBox())!];
      expect(a.y >= b.y && a.y + a.height <= b.y + b.height, view).toBe(true);
    }
  },
);

test('names of the menu are dark and of one size, and corners in a frame follow the frame', async ({
  page,
  browser,
}) => {
  await signUp(page);
  await page.request.post('/api/badges/seen');
  await page.request.patch('/api/layout/features', { data: { saving: true, investing: true, loans: true } });
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  await page.request.post('/api/bills', {
    data: { name: 'Prąd', amount: 120.5, cycle: 'monthly', anchor: tomorrow, accountId: null },
  });
  await page.setViewportSize({ width: 1360, height: 900 });
  await page.goto('/budget/spending');
  await expect(menu(page).locator('.tree')).toBeVisible();
  const text = await page.evaluate(() => {
    const probe = document.body.appendChild(document.createElement('i'));
    probe.style.color = 'var(--text)';
    const color = getComputedStyle(probe).color;
    probe.remove();
    return color;
  });
  const colors = await menu(page)
    .locator('.groups a')
    .evaluateAll((all) => all.map((a) => getComputedStyle(a).color));
  expect(new Set(colors)).toEqual(new Set([text]));
  await expect(menu(page).locator('.groups [aria-current=page]')).toHaveCount(1);
  expect(await contrasts(browser, page, '#menu', '.groups a', 7)).toEqual([]);
  const sizes = await menu(page)
    .locator('.pillar.open :is(.head, .line > a) > span')
    .evaluateAll((all) => all.map((e) => getComputedStyle(e).fontSize));
  expect(sizes.length).toBeGreaterThan(3);
  expect(new Set(sizes).size).toBe(1);

  const corners = await menu(page)
    .locator('.pillar.open')
    .evaluate((frame) => {
      const f = getComputedStyle(frame);
      const gap = parseFloat(f.borderTopWidth) + parseFloat(f.paddingTop);
      return {
        expected: parseFloat(f.borderTopLeftRadius) - gap,
        inner: [...frame.querySelectorAll('a')].map((a) =>
          parseFloat(getComputedStyle(a).borderTopLeftRadius),
        ),
      };
    });
  for (const r of corners.inner) expect(Math.abs(r - corners.expected)).toBeLessThanOrEqual(1);

  // Every pillar folded once, each name with room for its number and the arrow.
  const fits = () =>
    page.locator('#menu section.pillar:not(.open) .head').evaluateAll((all) =>
      all.flatMap((head) => {
        head.classList.add('counted');
        const name = head.querySelector(':scope > span') as HTMLElement;
        const cut = name.scrollWidth > name.clientWidth;
        const count = head.parentElement!.querySelector('.count')?.getBoundingClientRect();
        const over = count && name.getBoundingClientRect().right > count.left;
        head.classList.remove('counted');
        return cut || over ? [name.textContent] : [];
      }),
    );
  for (const language of ['pl', 'en']) {
    await page.request.patch('/api/auth/me', { data: { language } });
    for (const view of ['/budget', '/investments', '/loans']) {
      await page.goto(view);
      await expect(page.locator('#menu section.pillar.open')).toHaveCount(1);
      expect(await fits(), `${language} ${view}`).toEqual([]);
    }
  }
  await page.request.patch('/api/auth/me', { data: { language: 'pl' } });
  await page.goto('/investments');
  await expect(menu(page).getByTestId('menu-reminders')).toHaveCount(1);
  const full = await icons(page);
  await size(page).click();
  await expect(size(page)).toHaveAccessibleName('Schowaj menu');
  expect(await icons(page)).toEqual(full);
});

/** Contrast of two `rgb()` colours by WCAG. */
const ratio = (a: string, b: string) => {
  const light = (c: string) => {
    const [r, g, bl] = c.match(/[\d.]+/g)!.map((v) => {
      const x = Number(v) / 255;
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * r! + 0.7152 * g! + 0.0722 * bl!;
  };
  const [hi, lo] = [light(a), light(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

test('each pillar has its icon in its accent with no fill, and every frame is neutral', async ({ page }) => {
  await signUp(page);
  await page.request.patch('/api/layout/features', { data: { saving: true, investing: true, loans: true } });

  // The open pillar wears the frame of a folded one, whichever is open.
  for (const [url, open] of [
    ['/budget', 'saving'],
    ['/investments/assets', 'investing'],
    ['/loans', 'debts'],
  ] as const) {
    await page.goto(url);
    await expect(menu(page).locator(`.pillar.open[data-pillar=${open}]`)).toBeVisible();
    const frames = await menu(page)
      .locator('.pillar')
      .evaluateAll((all) =>
        all.map((p) => {
          const probe = document.createElement('i');
          probe.style.color = 'var(--menu-edge)';
          p.append(probe);
          const edge = getComputedStyle(probe).color;
          probe.remove();
          return { open: p.classList.contains('open'), color: getComputedStyle(p).borderTopColor, edge };
        }),
      );
    expect(frames, url).toHaveLength(3);
    for (const f of frames) expect(f.color, url).toBe(f.edge);
  }

  await page.goto('/investments/assets');
  await expect(menu(page).locator('.tree')).toBeVisible();
  const looks = () =>
    menu(page)
      .locator('.groups a > ui-icon:first-child')
      .evaluateAll((all) =>
        all.map((i) => {
          const s = getComputedStyle(i);
          const rgb = (hex: string) =>
            `rgb(${[1, 3, 5].map((k) => parseInt(hex.slice(k, k + 2), 16)).join(', ')})`;
          // What shows behind the icon: the fills of its ancestors laid over each other.
          const layers: number[][] = [];
          for (let e: Element | null = i.parentElement; e; e = e.parentElement) {
            const [r, g, b, a = 1] = getComputedStyle(e)
              .backgroundColor.match(/[\d.]+/g)!
              .map(Number);
            if (a > 0) layers.unshift([r!, g!, b!, a]);
          }
          const under = layers.reduce(
            (acc, [r, g, b, a]) => [0, 1, 2].map((k) => acc[k]! * (1 - a!) + [r, g, b][k]! * a!),
            [255, 255, 255],
          );
          const pillar = i.closest('.pillar');
          return {
            head: i.parentElement!.classList.contains('head'),
            open: pillar?.classList.contains('open') ?? false,
            fill: s.backgroundColor,
            color: s.color,
            accent: pillar ? rgb(getComputedStyle(pillar).getPropertyValue('--accent').trim()) : '',
            under: `rgb(${under.map(Math.round).join(', ')})`,
            size: i.getBoundingClientRect().width,
          };
        }),
      );
  for (const state of ['full', 'icons']) {
    const all = await looks();
    const heads = all.filter((l) => l.head);
    expect(heads, state).toHaveLength(3);
    expect(new Set(heads.map((h) => h.open))).toEqual(new Set([true, false]));
    for (const h of heads) {
      expect(h.color, state).toBe(h.accent);
      expect(h.fill, state).toBe('rgba(0, 0, 0, 0)');
      expect(h.size, state).toBe(all.find((l) => !l.head)!.size);
      expect(ratio(h.color, h.under), state).toBeGreaterThanOrEqual(3);
    }
    for (const e of all) expect(e.fill, state).toBe('rgba(0, 0, 0, 0)');
    // Middles of all icons stand on one vertical line.
    const centres = await menu(page)
      .locator('.groups a > ui-icon:first-child')
      .evaluateAll((all) =>
        all.map((e) => Math.round(e.getBoundingClientRect().x + e.getBoundingClientRect().width / 2)),
      );
    expect(new Set(centres).size, state).toBe(1);
    if (state === 'full') {
      // The name of a pillar starts where the names of its entries do.
      const starts = await menu(page)
        .locator('.pillar.open :is(.head, .line > a) > span')
        .evaluateAll((all) => all.map((e) => Math.round(e.getBoundingClientRect().x)));
      expect(new Set(starts).size).toBe(1);
      await size(page).click();
      await expect(size(page)).toHaveAccessibleName('Schowaj menu');
    }
  }

  // With forced colours the icon is still drawn, against the menu around it.
  await page.emulateMedia({ forcedColors: 'active' });
  const forced = await menu(page)
    .locator('.head > ui-icon:first-child')
    .evaluateAll((all) =>
      all.map((i) => {
        const r = i.getBoundingClientRect();
        return {
          stroke: getComputedStyle(i.querySelector('path')!).stroke,
          back: getComputedStyle(i.closest('nav')!).backgroundColor,
          seen: r.width > 0 && r.height > 0 && getComputedStyle(i).visibility === 'visible',
        };
      }),
    );
  expect(forced).toHaveLength(3);
  for (const f of forced) {
    expect(f.seen).toBe(true);
    expect(f.stroke).not.toBe('none');
    expect(f.stroke).not.toBe(f.back);
  }
  await page.emulateMedia({ forcedColors: 'none' });

  // The bar of a phone and its lists stay without fills.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/investments');
  const bar = page.getByRole('navigation', { name: 'Nawigacja', exact: true });
  await expect(bar).toBeVisible();
  const fills = (where: string) =>
    page
      .locator(where)
      .evaluateAll((all) =>
        all.map((i) => getComputedStyle(i).backgroundColor).filter((c) => c !== 'rgba(0, 0, 0, 0)'),
      );
  expect(await fills('app-phone-menu nav ui-icon')).toEqual([]);
  await page.locator('app-header .path button').click();
  await expect(page.getByRole('dialog', { name: 'Inwestowanie' })).toBeVisible();
  expect(await fills('ui-dialog ui-icon')).toEqual([]);
});
