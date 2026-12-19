import AxeBuilder from '@axe-core/playwright';
import { expect, type Page, test } from '@playwright/test';
import { mbankFile, signUp, upload, uploadBank, xtbFile } from './helpers';

/** Every view with everyday data. New views belong here. */
const VIEWS = [
  '/pulpit',
  '/transakcje',
  '/koperty',
  '/inwestycje',
  '/operacje',
  '/podatki',
  '/kredyty',
  '/kredyty/nowy',
  '/import',
  '/ustawienia',
  '/start',
  '/feedback',
  '/raporty',
  '/zapytaj',
  '/zapytaj?widok=mcp',
  '/rachunki',
  '/oszczedzanie',
  '/oszczedzanie?metoda=503020',
  '/oszczedzanie/50-30-20',
  '/skarbonki',
  '/firmy',
  '/pulpit?dostosuj=1',
  '/domownicy',
];
const WIDTHS = [360, 390, 768, 1024, 1280, 1680];
const LONG = 'Przedsiębiorstwo Handlowo-Usługowe Konstantynopolitańczykowianeczka i Wspólnicy sp. z o.o.';

async function seed(page: Page): Promise<string[]> {
  await signUp(page);
  await page.request.patch('/api/auth/me', {
    data: { name: 'Konstancja Maria', household: LONG.slice(0, 60) },
  });
  const month = new Date().toISOString().slice(0, 7);
  await uploadBank(
    page.request,
    mbankFile([
      [`${month}-01`, 'BIEDRONKA 1234', '', -1312.4],
      [`${month}-01`, 'NETFLIX', '', -49],
      [`${month}-01`, LONG, LONG, -123456.78],
      [`${month}-01`, 'Wynagrodzenie', 'Firma Przykład', 219200],
    ]),
  );
  await upload(
    page.request,
    xtbFile([
      ['Deposit', null, '2020-01-02T08:00:00', 500000, 'Blik'],
      ['Stock purchase', 'AAA.PL', '2020-01-02T10:00:00', -100000, 'OPEN BUY 1000 @ 100.00'],
      ['Stock purchase', 'BRAK.PL', '2021-06-01T10:00:00', -100000, 'OPEN BUY 1234.5678 @ 81.00'],
      ['Stock sell', 'AAA.PL', '2022-06-01T10:00:00', 65000, 'CLOSE BUY 500 @ 130.00'],
    ]),
  );
  await upload(
    page.request,
    xtbFile([['Stock purchase', 'AAA.PL', '2023-01-02T10:00:00', -1000, 'OPEN BUY 10 @ 100.00']], '2000002'),
  );
  await page.request.post('/api/investments/operations', {
    data: {
      newAccount: { name: LONG.slice(0, 60), broker: 'other', wrapper: 'ike' },
      items: [{ type: 'deposit', date: `${month}-01`, amount: 123456.78 }],
    },
  });
  const categories: { id: number; name: string }[] = await (
    await page.request.get('/api/bank/categories')
  ).json();
  for (const [i, name] of [LONG.slice(0, 40), 'Rozrywka'].entries()) {
    await page.request.post('/api/envelopes', {
      data: { month, name, group: i ? 'daily' : 'fixed', plan: 100, categoryIds: [categories[i * 5].id] },
    });
  }
  await page.request.post('/api/reminders', { data: { title: LONG, day: `${month}-01` } });
  for (const pub of [true, false]) {
    await page.request.post('/api/feedback', {
      data: { kind: 'idea', title: LONG.slice(0, 120), body: LONG, public: pub },
    });
  }
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
  for (const [kind, amount] of [
    ['payment', 123456.78],
    ['income', 219200],
  ] as const) {
    await page.request.post('/api/bills', {
      data: { name: LONG.slice(0, 60), kind, amount, cycle: 'quarterly', anchor: tomorrow },
    });
  }
  const loan = await page.request.post('/api/loans', {
    data: {
      name: 'Kredyt hipoteczny na mieszkanie',
      bank: 'Bank Przykład',
      amount: 1_380_000,
      firstDue: '2022-10-15',
      months: 360,
      rate: 7.05,
      kind: 'equal',
      rateType: 'periodic',
      fixedUntil: '2027-09-30',
      indexName: 'WIBOR 6M',
      indexRate: 3.97,
      margin: 2.1,
      grace: 6,
      feePercent: 1,
      feeUntil: '2027-09-30',
      homeValue: 1_999_999.99,
    },
  });
  await page.request.put('/api/savings', { data: { jars: true, payFirst: true, week52: true } });
  await page.request.post('/api/savings/jars', {
    data: { name: LONG.slice(0, 40), target: 1_234_567.89, monthly: 25_000, due: '2030-12', initial: 1000 },
  });
  const firm = await (
    await page.request.post('/api/bank/accounts', { data: { name: LONG.slice(0, 60) } })
  ).json();
  await page.request.patch(`/api/bank/accounts/${firm.id}`, {
    data: { balance: 1_234_567.89, balanceDate: new Date().toISOString().slice(0, 10) },
  });
  for (const back of [1, 2, 3]) {
    const d = new Date();
    d.setUTCDate(1);
    d.setUTCMonth(d.getUTCMonth() - back);
    await page.request.post('/api/bank/transactions', {
      data: { accountId: firm.id, date: d.toISOString().slice(0, 10), amount: -4321.5, description: LONG },
    });
  }
  const business = await page.request.post('/api/businesses', {
    data: {
      name: LONG.slice(0, 60),
      accountId: firm.id,
      tax: 'lump',
      lumpRate: 8.5,
      zus: 'full',
      vat: 'monthly',
    },
  });
  await page.request.post(`/api/businesses/${(await business.json()).id}/leases`, {
    data: {
      name: LONG.slice(0, 60),
      lessor: LONG.slice(0, 60),
      firstDue: `${Number(month.slice(0, 4)) - 1}${month.slice(4)}-15`,
      months: 36,
      installment: 123456.78,
      buyout: 12345.67,
    },
  });
  await page.request.post('/api/chat/consent');
  const chat = await page.request.post('/api/chat/ask', { data: { question: `Ile wydaliśmy na ${LONG}?` } });
  await page.request.post('/api/chat/ask', {
    data: { question: 'Jakie mamy salda kont?', threadId: (await chat.json()).threadId },
  });
  await page.request.post('/api/chat/ask', {
    data: { question: `Wydatki na ${LONG} miesięcznie`, threadId: (await chat.json()).threadId },
  });
  const invite = await (
    await page.request.post('/api/household/invites', {
      data: { email: `${Date.now()}@example.com`, role: 'child' },
    })
  ).json();
  const guest = await page.context().browser()!.newContext();
  const kid = await (
    await guest.request.post('/api/auth/join', {
      data: { token: invite.token, name: 'Bartłomiej-Konstanty Wielkopolski', password: 'correct-horse' },
    })
  ).json();
  await guest.close();
  await page.request.post('/api/household/invites', {
    data: { email: `czeka-${Date.now()}@example.com`, role: 'viewer' },
  });
  const loanId = (await loan.json()).id;
  return [
    `/kredyty/${loanId}`,
    `/kredyty/${loanId}/edytuj`,
    `/zapytaj?rozmowa=${(await chat.json()).threadId}`,
    `/domownicy?podglad=${kid.id}`,
  ];
}

/** What a careful eye would object to. Runs in the page. */
function flaws(): string[] {
  const out: string[] = [];
  const hidden = (e: Element) => {
    for (let p: Element | null = e; p; p = p.parentElement)
      if (getComputedStyle(p).clipPath !== 'none') return true;
    return false;
  };
  const visible = (e: Element) => {
    const r = e.getBoundingClientRect();
    const s = getComputedStyle(e);
    return r.width > 1 && r.height > 1 && s.visibility !== 'hidden' && !hidden(e);
  };
  const name = (e: Element) =>
    `<${e.tagName.toLowerCase()}> "${(e.textContent ?? '').trim().replace(/\s+/g, ' ').slice(0, 50)}"`;
  const lines = (e: Element) => {
    const range = document.createRange();
    range.selectNodeContents(e);
    const tops = [...range.getClientRects()].filter((r) => r.width > 1 && r.height > 6).map((r) => r.top);
    return tops.length ? Math.round((Math.max(...tops) - Math.min(...tops)) / 14) : 0;
  };

  const over = document.documentElement.scrollWidth - innerWidth;
  if (over > 0) out.push(`the page scrolls sideways by ${over}px`);

  for (const e of document.querySelectorAll('button, a[uiButton], [role="button"]')) {
    if (!visible(e)) continue;
    const r = e.getBoundingClientRect();
    if (r.width < 24 || r.height < 24)
      out.push(`too small to tap (${r.width | 0}x${r.height | 0}): ${name(e)}`);
    const wraps = getComputedStyle(e).whiteSpace !== 'nowrap';
    if (!wraps && e.scrollWidth > e.clientWidth + 1) out.push(`text wider than its button: ${name(e)}`);
  }
  for (const e of document.querySelectorAll('ui-stat strong, ui-pill, ui-segmented button, .num, td.right')) {
    if (
      visible(e) &&
      lines(e.matches('td') ? (e.querySelector('strong') ?? e) : e) > 1 &&
      !e.querySelector('.sub')
    )
      out.push(`a number or label broken into lines: ${name(e)}`);
  }
  const main = document.querySelector('main') ?? document.body;
  for (const e of main.querySelectorAll('*')) {
    if (!visible(e) || e.closest('svg') || !e.childNodes.length) continue;
    const s = getComputedStyle(e);
    const own = [...e.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
    if (
      own &&
      s.overflow === 'hidden' &&
      e.scrollWidth > e.clientWidth + 1 &&
      !e.hasAttribute('title') &&
      !e.matches('label')
    )
      out.push(`cut text without a title: ${name(e)}`);
    if (own && e.scrollWidth > e.clientWidth + 2 && s.overflow === 'visible' && s.display !== 'inline')
      out.push(`text sticks out of its box: ${name(e)}`);
    if (own && parseFloat(s.fontSize) < 12) out.push(`text below 12px: ${name(e)}`);
  }
  // Cards of one row should not overlap, and text should not cover text.
  const cards = [...document.querySelectorAll('ui-card')]
    .filter(visible)
    .map((e) => e.getBoundingClientRect());
  cards.forEach((a, i) =>
    cards.slice(i + 1).forEach((b) => {
      const inside = b.left >= a.left && b.right <= a.right && b.top >= a.top && b.bottom <= a.bottom;
      if (inside) out.push('a card inside a card');
      else if (a.left < b.right - 1 && b.left < a.right - 1 && a.top < b.bottom - 1 && b.top < a.bottom - 1)
        out.push('cards overlap');
    }),
  );
  return [...new Set(out)];
}

test('layout holds at every width with long names and large amounts', async ({ page }) => {
  test.setTimeout(120_000);
  const views = [...VIEWS, ...(await seed(page))];
  const found: string[] = [];
  for (const view of views) {
    await page.goto(view);
    await page.waitForLoadState('networkidle');
    for (const width of WIDTHS) {
      await page.setViewportSize({ width, height: 900 });
      await page.waitForTimeout(60);
      for (const f of await page.evaluate(flaws)) found.push(`${view} @${width}: ${f}`);
    }
  }
  expect(found.join('\n')).toBe('');
});

test('no accessibility violations', async ({ page }) => {
  test.setTimeout(120_000);
  const views = [...VIEWS, ...(await seed(page))];
  const found: string[] = [];
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    for (const view of views) {
      await page.goto(view);
      await page.waitForLoadState('networkidle');
      const { violations } = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
        .analyze();
      for (const v of violations)
        found.push(
          `${view} @${width}: ${v.id} ${v.nodes
            .slice(0, 3)
            .map((n) => n.target.join(' '))
            .join(' | ')}`,
        );
    }
  }
  expect(found.join('\n')).toBe('');
});

test('the welcome page for visitors holds at every width without accessibility violations', async ({
  page,
}) => {
  test.setTimeout(60_000);
  const found: string[] = [];
  await page.goto('/witaj');
  await page.waitForLoadState('networkidle');
  for (const width of WIDTHS) {
    await page.setViewportSize({ width, height: 900 });
    await page.waitForTimeout(60);
    for (const f of await page.evaluate(flaws)) found.push(`/witaj @${width}: ${f}`);
    if (width !== 390 && width !== 1280) continue;
    const { violations } = await new AxeBuilder({ page })
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze();
    for (const v of violations) found.push(`/witaj @${width}: ${v.id} ${v.nodes[0]?.target.join(' ')}`);
  }
  expect(found.join('\n')).toBe('');
});

test('the app-wide search holds with long names and has no accessibility violations', async ({ page }) => {
  await signUp(page);
  const month = new Date().toISOString().slice(0, 7);
  await uploadBank(page.request, mbankFile([[`${month}-01`, LONG, LONG, -123456.78]]));
  await page.request.post('/api/envelopes', {
    data: { month, name: LONG.slice(0, 40), group: 'daily', plan: 100, categoryIds: [] },
  });
  const found: string[] = [];
  for (const width of [390, 1280]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/pulpit');
    if (width < 960) {
      await page.getByRole('button', { name: 'Więcej' }).click();
      await page.getByRole('dialog').getByRole('button', { name: 'Szukaj albo zapytaj' }).click();
    } else {
      await page.getByRole('button', { name: /Szukaj albo zapytaj/ }).click();
    }
    await page.getByRole('combobox').fill('Przedsiębiorstwo');
    await expect(page.getByRole('option').first()).toBeVisible();
    await page.waitForLoadState('networkidle');
    for (const f of await page.evaluate(flaws)) found.push(`search @${width}: ${f}`);
    const { violations } = await new AxeBuilder({ page })
      .include('dialog[open]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze();
    for (const v of violations) found.push(`search @${width}: ${v.id} ${v.nodes[0]?.target.join(' ')}`);
  }
  expect(found.join('\n')).toBe('');
});
