import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';
import { flaws, focusFlaws } from './flaws';
import { headerAction } from './helpers';
import { test } from './seeded';

/** An action of the header; anything else is a button of the screen, the first of that name. */
const header = (name: string) => ({ header: name });
type Opener = string | RegExp | { header: string } | { radio: string };

/** Dialogs of the seeded screens, with what opens each. */
const DIALOGS: [view: string, opener: Opener][] = [
  ['/dashboard', 'Więcej'],
  ['/dashboard', 'Pulpit'],
  ['/transactions', header('Dodaj transakcję')],
  ['/transactions', /^Szczegóły: BIEDRONKA/],
  ['/investments/settings', /^Cel inwestycyjny/],
  ['/investments/settings', /^Plan portfela/],
  ['/accounts', 'Podaj saldo'],
  ['/accounts/{account}', header('Zmień saldo')],
  ['/accounts/{account}', header('Usuń konto')],
  ['/envelopes', header('Nowa koperta')],
  ['/envelopes', /^Przedsiębiorstwo/],
  ['/bills/regular', header('Dodaj stałą płatność')],
  ['/bills/regular', /^Przedsiębiorstwo/],
  ['/savings', { radio: '50/30/20' }],
  ['/savings', 'Pomóż mi wybrać'],
  ['/savings', /^Przedsiębiorstwo/],
  ['/savings', 'Zmień: Wyzwanie 52 tygodni'],
  ['/savings', /^Słowa spoza kopert/],
  ['/savings/50-30-20', /^Włącz$/],
  ['/savings/jars', header('Nowa skarbonka')],
  ['/savings/jars', 'Odłóż albo wyjmij'],
  ['/savings/jars', 'Zmień'],
  ['/loans/{loan}', header('Nadpłata lub zmiana stopy')],
  ['/loans/{loan}', header('Usuń kredyt')],
  ['/household', header('Zaproś osobę')],
  ['/household', 'Odbierz dostęp'],
  ['/crest', header('Ustawienia herbu')],
  ['/businesses', 'Dodaj firmę'],
  ['/businesses', 'Zmień ustawienia'],
  ['/businesses', 'Dodaj leasing'],
  ['/investments/accounts', 'Dodaj konto'],
  ['/investments/accounts', /^Zmień konto Przed/],
  ['/investments/operations', header('Dodaj transakcję')],
  ['/investments/operations', /^Wpłata/],
  ['/investments', 'Ustal cel'],
  ['/import?source=xtb', /^Jak to zrobić/],
  ['/import?source=mail', /^Jak to zrobić.*skrzynki/],
  ['/import?source=mail', /^Jak to zrobić.*Sejf/],
  ['/settings/account', /^E-mail/],
  ['/settings/account', /^Hasło/],
  ['/settings/account', /^Dwuetapowe logowanie/],
  ['/settings/account', /^Urządzenia/],
  ['/settings/account', /^Agent AI/],
  ['/investments/assets?view=mix', 'Ustal plan'],
  ['/investments/assets?view=mix', 'Klasy i regiony'],
  ['/investments/assets?view=mix', 'Udostępnij skład portfela'],
  ['/investments', 'Udostępnij wynik portfela'],
  ['/investments/results', /^Udostępnij rok/],
  ['/savings/jars', /^Udostępnij drogę do celu/],
  ['/reports', 'Udostępnij zmianę majątku netto'],
  ['/settings/account', /^Usuń konto/],
];

async function openDialog(page: Page, opener: Opener) {
  if (typeof opener === 'object' && 'header' in opener)
    return (await headerAction(page, opener.header)).click();
  if (typeof opener === 'object' && 'radio' in opener)
    return page.getByRole('radio', { name: opener.radio }).check();
  if (opener === 'Pulpit') return page.getByRole('link', { name: opener }).first().click();
  const button = page.getByRole('button', { name: opener, exact: typeof opener === 'string' });
  await button.filter({ visible: true }).first().click();
}

for (const [view, opener] of DIALOGS) {
  const by =
    typeof opener === 'object' && 'header' in opener
      ? opener.header
      : typeof opener === 'object' && 'radio' in opener
        ? opener.radio
        : String(opener);
  test(`the dialog of ${by} on ${view} is whole on a phone, without accessibility violations`, async ({
    page,
    open,
  }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await open(view);
    await openDialog(page, opener);
    const dialog = page.locator('dialog[open]');
    await expect(dialog).toBeVisible();
    await page.waitForLoadState('networkidle');
    const found: string[] = [];
    for (const width of [320, 390]) {
      await page.setViewportSize({ width, height: 844 });
      await page.waitForTimeout(60);
      const all = await page.evaluate(flaws);
      const wide = await dialog.evaluate((d) => d.scrollWidth - d.clientWidth);
      if (wide > 0) all.push(`the dialog scrolls sideways by ${wide}px`);
      found.push(...all.map((f) => `@${width}: ${f}`));
    }
    found.push(...(await page.evaluate(focusFlaws)));
    const { violations } = await new AxeBuilder({ page })
      .include('dialog[open]')
      .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa', 'best-practice'])
      .analyze();
    found.push(...violations.map((v) => `${v.id} ${v.nodes[0]?.target.join(' ')}`));
    expect(found).toEqual([]);
  });
}
