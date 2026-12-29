import { readFileSync } from 'node:fs';
import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { joinHousehold, mbankFile, noSidewaysScroll, signUp, upload, uploadBank, xtbFile } from './helpers';
import { test as onSeeded } from './seeded';
import { onDay } from './on-day';

const DAY = '2026-12-25';

/** The story is told on 2026-12-25. */
const test = onDay(DAY);
const NAMES = [
  ['Jedzenie', 'shopping'],
  ['Na mieście', 'food'],
  ['Transport', 'transport'],
  ['Zdrowie', 'health'],
  ['Rozrywka', 'fun'],
];

interface State {
  /** What is left in each envelope of 334. */
  left: number[];
  state?: 'ok' | 'fast' | 'over';
  pool?: number;
  name?: string;
}

/** The dashboard of the real server with a month put in, so any state shows on any day the test runs. */
async function open(page: Page, s: State | null) {
  await page.clock.setFixedTime(`${DAY}T12:00:00Z`);
  await page.route('**/api/dashboard?**', async (route) => {
    const answer = await route.fetch();
    const d = await answer.json();
    const each = 334;
    const amount = each * (s?.left.length ?? 0);
    const left = s?.left.reduce((x, y) => x + y, 0) ?? 0;
    const spent = s ? amount - left : 1423;
    Object.assign(d.budget, {
      month: '2026-12',
      pool: s?.pool ?? 0,
      amount,
      left,
      spent,
      perDay: Math.max(0, left / 7),
      state: s?.state ?? 'ok',
      days: Array.from({ length: 25 }, (_, i) => (spent * (i + 1)) / 25),
      previous: s ? null : Array.from({ length: 30 }, (_, i) => (i + 1) * 63.2),
      envelopes: (s?.left ?? []).map((x, i) => ({
        id: i + 1,
        name: (i === 1 && s?.name) || (NAMES[i]?.[0] ?? `Koperta ${i + 1}`),
        icon: NAMES[i % 5]![1],
        color: (i % 7) + 1,
        amount: each,
        left: x,
        over: x < 0,
      })),
    });
    await route.fulfill({ response: answer, json: d });
  });
  await page.goto('/dashboard');
  await expect(page.getByTestId('budget').locator('.big')).toBeVisible();
}

/** A home with one purchase, so the dashboard is not the one for a new person. */
async function home(page: Page) {
  await signUp(page);
  await uploadBank(page.request, mbankFile([['2026-12-01', 'BIEDRONKA', '', -50, 900]]));
}

const STATES: [string, State | null, string[]][] = [
  [
    'on pace',
    { left: [97, 30, 13, 60, 41] },
    ['Do wydania', '241 zł', 'W tempie', '34 zł dziennie do końca grudnia'],
  ],
  [
    'too fast',
    { left: [97, -67, 13, 60, 41], state: 'fast' },
    ['Do wydania', '144 zł', 'Za szybko', 'Wystarczy, jeśli zejdziesz do 20 zł dziennie'],
  ],
  [
    'over the plan',
    { left: [97, -267, -13, 60, 2], state: 'over', pool: 1022 },
    ['Ponad plan', '121 zł', '1 022 zł czeka na podział, możesz z nich dołożyć'],
  ],
  ['without envelopes', null, ['Wydane w grudniu', '1 423 zł', '157 zł mniej niż w listopadzie o tej porze']],
];

test('the first card speaks for each state of the month, and all of it is on the first screen of a phone', async ({
  page,
}) => {
  await home(page);
  for (const [name, state, words] of STATES) {
    await page.unrouteAll();
    for (const width of [1280, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await open(page, state);
      const card = page.getByTestId('budget');
      const text = (await card.innerText()).replace(/\s/g, ' ');
      for (const w of words) expect(text, name).toContain(w);
      // The largest number is the only one of its size.
      const sizes = await page.locator('main *').evaluateAll((all) => {
        const own = all.filter((e) =>
          [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()),
        );
        const of = own.map((e) => parseFloat(getComputedStyle(e).fontSize));
        return of.filter((x) => x === Math.max(...of)).length;
      });
      expect(sizes, name).toBe(1);
      await noSidewaysScroll(page);
      if (width === 390) {
        const menu = (await page.locator('app-phone-menu nav').first().boundingBox())!;
        const end = (await card.boundingBox())!;
        expect(end.y + end.height, name).toBeLessThanOrEqual(menu.y);
      }
      const { violations } = await new AxeBuilder({ page }).include('[data-testid=budget]').analyze();
      expect(
        violations.map((v) => v.id),
        name,
      ).toEqual([]);
    }
  }
});

test('the chart says the day and both amounts to a mouse, the keyboard and a finger', async ({
  page,
  browser,
}) => {
  await home(page);
  const says = /10 grudnia: wydane 572 zł, równe tempo 539 zł/;
  const month = { left: [97, 30, 13, 60, 41] };
  const line = (p: Page) => p.locator('ui-pace-chart p');
  const text = async (p: Page) => (await line(p).innerText()).replace(/\s/g, ' ');
  await open(page, month);
  const chart = page.getByRole('slider', { name: 'Wydatki dzień po dniu na tle równego tempa' });
  await expect(line(page)).toHaveText('Stałe opłaty liczymy osobno');
  const box = (await chart.boundingBox())!;
  const x = box.x + 6 + ((box.width - 12) * 9) / 30;
  await page.mouse.move(x, box.y + 60);
  await expect.poll(() => text(page)).toMatch(says);
  await page.mouse.move(5, 5);
  await expect(line(page)).toHaveText('Stałe opłaty liczymy osobno');

  await chart.focus();
  await page.keyboard.press('Home');
  for (let i = 0; i < 9; i++) await page.keyboard.press('ArrowRight');
  await expect
    .poll(async () => (await chart.getAttribute('aria-valuetext'))!.replace(/\s/g, ' '))
    .toMatch(says);
  // Days to come are not there yet.
  await page.keyboard.press('End');
  await page.keyboard.press('ArrowRight');
  await expect(chart).toHaveAttribute('aria-valuenow', '25');
  await page.keyboard.press('Escape');
  await expect(line(page)).toHaveText('Stałe opłaty liczymy osobno');

  const phone = await browser.newContext({
    storageState: await page.context().storageState(),
    viewport: { width: 390, height: 844 },
    hasTouch: true,
    isMobile: true,
  });
  const touch = await phone.newPage();
  await open(touch, month);
  const small = (await touch.locator('ui-pace-chart .plot').boundingBox())!;
  await touch.touchscreen.tap(small.x + 6 + ((small.width - 12) * 9) / 30, small.y + 50);
  await expect.poll(() => text(touch)).toMatch(says);
  await phone.close();
});

test('1, 5, 8 and 12 envelopes fit with a long name; of twelve the seven closest to their end', async ({
  page,
}) => {
  await home(page);
  const name = 'Zajęcia dodatkowe i wycieczki szkolne dzi';
  for (const count of [1, 5, 8, 12]) {
    await page.unrouteAll();
    for (const width of [320, 390, 1280]) {
      await page.setViewportSize({ width, height: 844 });
      await open(page, { left: Array.from({ length: count }, (_, i) => 300 - i * 25), name });
      const tiles = page.getByTestId('budget').getByRole('listitem');
      await expect(tiles).toHaveCount(Math.min(8, count));
      const cut = await tiles.evaluateAll((all) =>
        all.flatMap((li) =>
          [...li.querySelectorAll('.name, strong')]
            .filter((e) => {
              const [a, b] = [e.getBoundingClientRect(), li.getBoundingClientRect()];
              return e.scrollWidth > e.clientWidth + 1 || a.bottom > b.bottom - 4 || a.right > b.right + 0.5;
            })
            .map((e) => e.textContent),
        ),
      );
      expect(cut, `${count} @${width}`).toEqual([]);
      await noSidewaysScroll(page);
    }
  }
  const tiles = page.getByTestId('budget').getByRole('listitem');
  await expect(tiles.first()).toContainText('Koperta 12');
  await expect(tiles.last()).toContainText('Wszystkie');
  await expect(tiles.last()).toContainText('+5');
  await tiles.last().getByRole('link').click();
  await expect(page).toHaveURL(/\/envelopes$/);
});

test('a name of eight letters takes one line in a small envelope on a phone', async ({ page }) => {
  await home(page);
  await page.setViewportSize({ width: 390, height: 844 });
  for (const count of [5, 8]) {
    await page.unrouteAll();
    await open(page, { left: Array.from({ length: count }, (_, i) => 300 - i * 25), name: 'Prezenty' });
    const names = page.getByTestId('budget').locator('ui-envelope .name');
    await expect(names).toHaveCount(count);
    const broken = await names.evaluateAll((all) =>
      all
        .filter((e) => (e.textContent ?? '').trim().length <= 8)
        .filter((e) => e.getBoundingClientRect().height > 1.5 * parseFloat(getComputedStyle(e).lineHeight))
        .map((e) => e.textContent),
    );
    expect(broken, `${count}`).toEqual([]);
  }
});

test('three things to do show and the rest on demand; reminders and steps of saving are one list', async ({
  page,
}) => {
  await signUp(page);
  await uploadBank(page.request, mbankFile([['2026-12-01', 'Zakupy przykładowe', '', -50]]));
  await page.request.put('/api/savings', {
    data: { week52: true, week52Start: '2026-12-21', week52Down: false },
  });
  for (const title of ['Oddać książki', 'Kupić opał'])
    await page.request.post('/api/reminders', { data: { title, day: DAY } });
  await page.clock.setFixedTime(`${DAY}T12:00:00Z`);
  await page.goto('/dashboard');
  const todo = page.getByTestId('todo');
  const rows = todo.getByRole('listitem');
  await expect(rows).toHaveCount(3);
  await expect(rows.nth(0)).toContainText('Ustal, ile chcesz wydawać');
  await todo.getByRole('button', { name: 'Jeszcze 3' }).click();
  await expect(rows).toHaveCount(6);
  await expect(rows.nth(3)).toContainText('wyzwanie 52 tygodni, tydzień 1');
  await expect(rows.nth(4)).toContainText('bez kategorii');
  await expect(rows.nth(5)).toContainText('Podaj saldo konta');
  // One button in a row, no dots.
  await expect(todo.getByRole('button', { name: /^Zrobione: / })).toHaveCount(2);
  for (const row of await rows.all()) await expect(row.locator('a, button')).toHaveCount(1);
  await rows.nth(3).getByRole('button', { name: 'Odłożone' }).click();
  await expect(rows).toHaveCount(5);
  await todo.getByRole('button', { name: 'Pokaż mniej' }).click();
  await expect(rows).toHaveCount(3);
});

test('payments ahead are absent without payments, and a row opens Payments @phone', async ({ page }) => {
  await home(page);
  await page.clock.setFixedTime(`${DAY}T12:00:00Z`);
  await page.goto('/dashboard');
  await expect(page.getByTestId('budget')).toBeVisible();
  await expect(page.getByTestId('ahead')).toHaveCount(0);
  for (const [name, anchor, amount] of [
    ['Przedszkole', '2026-12-30', 820],
    ['Czynsz', '2027-01-02', 780.6],
  ])
    await page.request.post('/api/bills', { data: { name, anchor, amount, cycle: 'monthly' } });
  await page.reload();
  const ahead = page.getByTestId('ahead');
  await expect(ahead).toContainText(/do końca miesiąca: 820\szł/);
  await expect(ahead.getByRole('listitem').nth(1)).toContainText(/2sty.*Czynsz\s*781\szł/);
  await ahead.getByRole('listitem').nth(1).click();
  await expect(page).toHaveURL(/\/bills$/);
});

test('what changed: accounts and loans once each, investments in a card of their own, and a child sees no accounts of others', async ({
  page,
  browser,
}) => {
  await home(page);
  await upload(
    page.request,
    xtbFile([['Stock purchase', 'AAA.PL', '2024-01-02T10:00:00', -1000, 'OPEN BUY 10 @ 100']]),
  );
  await page.request.post('/api/loans', {
    data: { name: 'Dom', amount: 98_765, firstDue: '2026-01-15', months: 120, rate: 5, kind: 'equal' },
  });
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
  await page.goto('/dashboard');
  const changes = page.getByTestId('changes');
  await expect(changes.getByRole('listitem')).toHaveCount(2);
  await expect(changes.getByTestId('accounts')).toContainText(/900\szł/);
  await expect(changes.getByTestId('loans')).toBeVisible();
  await expect(page.getByTestId('portfolio')).toBeVisible();
  const amounts = [
    ...(await changes.locator('.sum strong').allTextContents()),
    await page.getByTestId('portfolio').getByTestId('value').innerText(),
  ];
  const all = (await page.locator('main').innerText()).replace(/\s/g, ' ');
  for (const a of amounts) expect(all.split(a.trim().replace(/\s/g, ' ')), a).toHaveLength(2);

  await page.request.patch('/api/layout/features', { data: { investing: false } });
  await page.reload();
  await expect(changes.getByRole('listitem')).toHaveCount(2);
  await expect(page.getByTestId('portfolio')).toHaveCount(0);

  const { householdId } = await (await page.request.get('/api/auth/me')).json();
  const kid = await browser.newPage();
  await signUp(kid);
  await joinHousehold(kid, householdId, 'child');
  await kid.request.post('/api/reminders', { data: { title: 'Oddać książki', day: '2026-12-01' } });
  await kid.goto('/dashboard');
  await expect(kid.getByText('Oddać książki')).toBeVisible();
  await expect(kid.getByTestId('accounts')).toHaveCount(0);
  await expect(kid.getByText(/900\szł/)).toHaveCount(0);
  await kid.close();
});

test('who only looks sees no action that changes data', async ({ page, browser }) => {
  await home(page);
  const { householdId } = await (await page.request.get('/api/auth/me')).json();
  await page.request.post('/api/envelopes', { data: { month: '2026-12', name: 'Jedzenie', amount: 100 } });
  const viewer = await browser.newPage();
  await signUp(viewer);
  await joinHousehold(viewer, householdId, 'viewer');
  // What the crest of the home brings is no action on data; heard, it leaves the list.
  await viewer.request.get('/api/badges/news');
  await viewer.request.post('/api/badges/seen');
  await viewer.clock.setFixedTime(`${DAY}T12:00:00Z`);
  await viewer.goto('/dashboard');
  await expect(viewer.getByTestId('budget')).toBeVisible();
  await expect(viewer.getByTestId('todo')).toContainText('Wszystko zrobione');
  await expect(
    viewer.locator('main').getByRole('link', { name: /Dołóż|Rozdziel|Popraw|Przypisz|Import/ }),
  ).toHaveCount(0);
  await viewer.close();
});

onSeeded('the seeded home is at most 2060 px high on a phone and does not jump', async ({ page, open }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.addInitScript(() => {
    const w = window as unknown as { shift: number };
    w.shift = 0;
    new PerformanceObserver((list) => {
      for (const e of list.getEntries()) w.shift += (e as unknown as { value: number }).value;
    }).observe({ type: 'layout-shift', buffered: true });
  });
  await open('/dashboard');
  await expect(page.getByTestId('changes')).toBeVisible();
  await page.waitForLoadState('networkidle');
  // 1960 px, one more row that a card has on some days of a month, and letters drawn a little taller elsewhere.
  expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBeLessThanOrEqual(2060);
  expect(await page.evaluate(() => (window as unknown as { shift: number }).shift)).toBeLessThanOrEqual(0.1);
});

const EN = JSON.parse(readFileSync('apps/web/src/i18n/en.json', 'utf8')) as Record<string, string>;

/** Words of names and notes in the card of changes that a line break cuts in two. */
const cutWords = (page: Page) =>
  page.getByTestId('changes').evaluate((card) =>
    [...card.querySelectorAll('.name > *')].flatMap((e) => {
      const text = e.firstChild!;
      let at = 0;
      return text.textContent!.split(' ').filter((word) => {
        const range = document.createRange();
        range.setStart(text, at);
        range.setEnd(text, at + word.length);
        at += word.length + 1;
        return new Set([...range.getClientRects()].map((r) => Math.round(r.top))).size > 1;
      });
    }),
  );

test('no name in the card of changes is cut inside a word, in Polish and in English', async ({ page }) => {
  await home(page);
  await upload(
    page.request,
    xtbFile([['Stock purchase', 'AAA.PL', '2024-01-02T10:00:00', -1000, 'OPEN BUY 10 @ 100']]),
  );
  await page.request.post('/api/loans', {
    data: { name: 'Dom', amount: 98_765, firstDue: '2026-01-15', months: 120, rate: 5, kind: 'equal' },
  });
  await expect
    .poll(async () => (await (await page.request.get('/api/investments/portfolio')).json()).syncing)
    .toBe(false);
  const english = {
    accounts: [EN['dashboard.onAccounts'], EN['dashboard.balanceToday']],
    loans: [EN['common.loans'], EN['dashboard.leftToPay']],
  };
  for (const width of [1280, 1000, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/dashboard');
    const changes = page.getByTestId('changes');
    await expect(changes.getByRole('listitem')).toHaveCount(2);
    expect(await cutWords(page), `pl @${width}`).toEqual([]);
    await changes.evaluate((card, english) => {
      for (const [id, texts] of Object.entries(english))
        card.querySelectorAll(`[data-testid=${id}] .name > *`).forEach((e, i) => (e.textContent = texts[i]!));
    }, english);
    await expect(changes.getByTestId('loans')).toContainText('Loans');
    expect(await cutWords(page), `en @${width}`).toEqual([]);
    await noSidewaysScroll(page);
  }
});

test('a tap in the middle of a thing to do does what its button does @phone', async ({ page }) => {
  await signUp(page);
  await uploadBank(page.request, mbankFile([['2026-12-01', 'Zakupy przykładowe', '', -50]]));
  await page.request.put('/api/savings', {
    data: { week52: true, week52Start: '2026-12-21', week52Down: false },
  });
  await page.request.post('/api/bills', {
    data: { name: 'Czynsz', anchor: DAY, amount: 780, cycle: 'monthly' },
  });
  await page.clock.setFixedTime(`${DAY}T12:00:00Z`);
  await page.goto('/dashboard');
  const todo = page.getByTestId('todo');
  const row = (text: string | RegExp) => todo.getByRole('listitem').filter({ hasText: text });
  const tap = async (text: string | RegExp) => {
    const box = (await row(text).boundingBox())!;
    // Left of the middle: the menu of the dots may open over the middle of its row.
    const [x, y] = [box.x + box.width / 3, box.y + box.height / 2];
    if (page.viewportSize()!.width < 500) await page.touchscreen.tap(x, y);
    else await page.mouse.click(x, y);
  };
  await expect(row('Ustal, ile chcesz wydawać')).toBeVisible();
  await tap('Ustal, ile chcesz wydawać');
  await expect(page).toHaveURL(/\/envelopes$/);

  await page.goto('/dashboard');
  await todo.getByRole('button', { name: /^Jeszcze/ }).click();
  await expect(row('Czynsz')).toHaveCount(1);
  await tap('Czynsz');
  await expect(row('Czynsz')).toHaveCount(0);
  await expect(todo.getByRole('button', { name: 'Cofnij: Czynsz' })).toBeFocused();
  await expect(page).toHaveURL(/\/dashboard$/);

  await page.goto('/dashboard');
  await todo.getByRole('button', { name: /^Jeszcze/ }).click();
  await expect(row('wyzwanie 52 tygodni')).toHaveCount(1);
  await tap('wyzwanie 52 tygodni');
  await expect(row('wyzwanie 52 tygodni')).toHaveCount(0);
});
