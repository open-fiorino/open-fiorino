import { expect, type Page, test } from '@playwright/test';
import { mbankFile, signUp, uploadBank, viewLink } from './helpers';
import { test as onSeeded } from './seeded';

const PHONE = { width: 390, height: 844 };

/** The control with the focus and where it lies against the bottom menu. */
const focused = (page: Page) =>
  page.evaluate(() => {
    const e = document.activeElement as HTMLElement;
    const shown = e.matches('input') && e.offsetWidth < 2 ? (e.closest('label') ?? e.parentElement!) : e;
    const r = shown.getBoundingClientRect();
    const under = [...document.querySelectorAll('app-phone-menu .bar, app-phone-menu .rest')].some((bar) => {
      const b = bar.getBoundingClientRect();
      return r.right > b.left && r.left < b.right && r.bottom > b.top + 1 && r.top < b.bottom - 1;
    });
    return {
      name: `${e.tagName} ${e.getAttribute('aria-label') ?? e.textContent?.trim().slice(0, 40)}`,
      under: under && !e.closest('app-phone-menu') && r.height < innerHeight / 2,
      inMain: !!e.closest('main'),
      sort: e.matches('th .sort'),
    };
  });

for (const view of ['/dashboard', '/loans/new', '/household'])
  onSeeded(`Tab through ${view} on a phone never stops under the bottom menu`, async ({ page, open }) => {
    await page.setViewportSize(PHONE);
    await open(view);
    const covered: string[] = [];
    let steps = 0;
    for (let away = 0; steps < 200 && away < 3; steps++) {
      await page.keyboard.press('Tab');
      const at = await focused(page);
      if (at.under) covered.push(at.name);
      away = steps > 5 && !at.inMain ? away + 1 : 0;
    }
    expect(steps).toBeGreaterThan(15);
    expect(covered).toEqual([]);
  });

test('the first wrong field of a form is whole on the screen of a phone', async ({ page }) => {
  await page.setViewportSize(PHONE);
  await signUp(page);
  await page.goto('/loans/new');
  await page.getByRole('button', { name: 'Zapisz kredyt' }).click();
  const name = page.getByLabel('Nazwa');
  await expect(name).toBeFocused();
  await expect(name).toBeInViewport({ ratio: 1 });
  await expect(page.getByText('Uzupełnij to pole').first()).toBeInViewport({ ratio: 1 });
  expect((await focused(page)).under).toBe(false);

  // The same when the wrong field is the last one the person left empty.
  await name.fill('Dom');
  await page.getByLabel('Kwota kredytu').fill('100000');
  await page.getByRole('button', { name: 'Zapisz kredyt' }).click();
  expect((await focused(page)).under).toBe(false);
});

test('headings of a short table on a phone are read but not focused; six rows show them to sort by', async ({
  page,
}) => {
  await page.setViewportSize(PHONE);
  await signUp(page);
  const add = async (from: number, to: number) => {
    for (let n = from; n <= to; n++)
      expect((await page.request.post('/api/bank/accounts', { data: { name: `Konto ${n}` } })).ok()).toBe(
        true,
      );
  };
  await add(1, 5);
  await page.goto('/accounts');
  await expect(page.getByRole('row', { name: /Konto 5/ })).toBeVisible();
  await expect(page.locator('main table')).toMatchAriaSnapshot(`
    - rowgroup:
      - row:
        - columnheader "Konto"
        - columnheader "Saldo"
  `);
  for (let i = 0; i < 40; i++) {
    await page.keyboard.press('Tab');
    expect((await focused(page)).sort).toBe(false);
  }

  await add(6, 6);
  await page.reload();
  const sort = page.locator('main th').getByRole('button', { name: 'Konto', exact: true });
  await expect(sort).toBeVisible();
  await sort.focus();
  await page.keyboard.press('Enter');
  const first = page.locator('main tbody tr').first();
  await expect(first).toContainText('Konto 1');
  await page.keyboard.press('Enter');
  await expect(first).toContainText('Konto 6');
});

test('a new screen takes the focus to its title; a choice on the same screen leaves it', async ({ page }) => {
  await signUp(page);
  await page.request.post('/api/loans', {
    data: { name: 'Hipoteka', amount: 100000, firstDue: '2025-01-15', months: 120, rate: 7, kind: 'equal' },
  });
  await uploadBank(page.request, mbankFile([['2026-12-01', 'BIEDRONKA', '', -50]]));
  await page.goto('/loans');
  await expect(page.getByRole('heading', { name: 'Kredyty', level: 1 })).not.toBeFocused();
  await page.locator('main ui-card a[href^="/loans/"]').first().click();
  const title = (name: string) => page.getByRole('heading', { name, level: 1 });
  await expect(title('Hipoteka')).toBeFocused();
  expect(await title('Hipoteka').evaluate((h) => getComputedStyle(h).outlineStyle)).toBe('none');
  await page.keyboard.press('Tab');
  expect(
    await page.evaluate(() => {
      const [h, now] = [document.querySelector('h1')!, document.activeElement!];
      const all = [...document.querySelectorAll<HTMLElement>('main a[href], main button')].filter(
        (e) => e.checkVisibility() && h.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING,
      );
      return now === all[0];
    }),
  ).toBe(true);

  await viewLink(page, 'Harmonogram').focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/view=schedule/);
  await expect(viewLink(page, 'Harmonogram')).toBeFocused();

  const nav = page.getByRole('navigation', { name: 'Główna nawigacja' });
  // A folded pillar opens its first screen.
  await nav.locator('.head').filter({ hasText: 'Oszczędzanie' }).click();
  await expect(title('Konta')).toBeFocused();
  await nav.getByRole('link', { name: 'Budżet' }).click();
  await expect(title('Budżet')).toBeFocused();
  const earlier = page.getByRole('button', { name: 'Poprzedni miesiąc' });
  await earlier.focus();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/month=/);
  await page.waitForLoadState('networkidle');
  await expect(earlier).toBeFocused();

  await nav.getByRole('link', { name: 'Transakcje' }).click();
  await expect(title('Transakcje')).toBeFocused();
  await page.getByRole('button', { name: /^Filtry/ }).click();
  const kind = page.getByLabel('Rodzaj');
  await kind.focus();
  await kind.selectOption({ label: 'Wydatki' });
  await expect(page).toHaveURL(/kind=/);
  await page.waitForLoadState('networkidle');
  await expect(kind).toBeFocused();
});

test('after removing a reminder or a rule the focus goes to its neighbour', async ({ page }) => {
  await signUp(page);
  for (const [n, title] of ['Pierwsze', 'Drugie', 'Trzecie'].entries())
    await page.request.post('/api/reminders', { data: { title, day: `2030-01-0${n + 1}` } });
  await page.goto('/settings');
  const bin = (title: string) => page.getByRole('button', { name: `Usuń przypomnienie: ${title}` });
  const remove = async (title: string) => {
    await bin(title).focus();
    await page.keyboard.press('Enter');
    await expect(bin(title)).toHaveCount(0);
  };
  await remove('Pierwsze');
  await expect(bin('Drugie')).toBeFocused();
  await remove('Trzecie');
  await expect(bin('Drugie')).toBeFocused();
  await remove('Drugie');
  await expect(page.locator('#przypomnienia').getByRole('heading', { level: 2 }).first()).toBeFocused();

  const { id } = await (
    await page.request.post('/api/envelopes', { data: { month: '2026-12', name: 'Hobby', amount: 10 } })
  ).json();
  for (const word of ['modele', 'klocki'])
    await page.request.post(`/api/envelopes/${id}/shops`, { data: { word } });
  await page.goto(`/envelopes?month=2026-12&envelope=${id}`);
  await page.getByRole('dialog').getByRole('button', { name: 'Zmień' }).click();
  const words = page.getByRole('button', { name: /^Usuń: / });
  await expect(words).toHaveCount(2);
  const [first, second] = await words.evaluateAll((all) => all.map((b) => b.getAttribute('aria-label')!));
  await page.getByRole('button', { name: first!, exact: true }).focus();
  await page.keyboard.press('Enter');
  await expect(page.getByRole('button', { name: first!, exact: true })).toHaveCount(0);
  await expect(page.getByRole('button', { name: second!, exact: true })).toBeFocused();
});

test('a message after an action is said once, by the shared region', async ({ page }) => {
  await signUp(page);
  await page.goto('/settings');
  const card = page.locator('#przypomnienia');
  const region = page.locator('body > [data-announcer]');
  await expect(region).toHaveAttribute('aria-live', 'polite');
  await expect(region).toHaveAttribute('data-announcer', '');
  await card.getByLabel('O czym przypomnieć').fill('Przegląd auta');
  await card.getByLabel('Dzień').fill('2030-01-02');
  await card.getByRole('button', { name: 'Dodaj przypomnienie' }).click();
  await expect(region).toHaveAttribute('data-announcer', /.+/);
  const said = (await region.getAttribute('data-announcer'))!;
  const notice = page.locator('ui-notice', { hasText: said });
  await expect(notice).toBeVisible();
  await expect(notice).not.toHaveAttribute('role', /./);
  expect(await notice.locator('[role=status], [role=alert], [aria-live]').count()).toBe(0);
});

onSeeded('the cash flow is two lists with names and amounts for a screen reader', async ({ page, open }) => {
  await open('/budget');
  const list = (name: string) => page.getByRole('list', { name });
  await expect(list('Skąd przyszły').getByRole('listitem').first()).toContainText(/219\s200/);
  await expect(
    list('Na co poszły')
      .getByRole('listitem')
      .filter({ hasNotText: /\d\s?zł/ }),
  ).toHaveCount(0);
});

test('the open view is outlined for the keyboard only @phone', async ({ page }) => {
  await signUp(page);
  await page.goto('/budget');
  // In the menu on a computer, on the screen on a phone.
  const on = page.locator(':is(app-header .strip, #menu .tree) [aria-current=page]:visible');
  const outline = () => on.evaluate((e) => getComputedStyle(e).outlineStyle);
  await expect(on).toBeVisible();
  await page.waitForTimeout(200);
  expect(await outline()).toBe('none');
  await viewLink(page, 'Wydatki').click();
  await expect(on).toHaveText('Wydatki');
  await page.waitForTimeout(200);
  expect(await outline()).toBe('none');
  await viewLink(page, 'Miesiąc').focus();
  await page.keyboard.press('Enter');
  await expect(on).toHaveText('Miesiąc');
  await expect(on).toBeFocused();
  expect(await outline()).toBe('solid');
});
