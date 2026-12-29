import { z } from 'zod';
import { describe, expect, it } from 'vitest';
import {
  chooseLanguage,
  inLanguage,
  language,
  locale,
  markKept,
  ownAmount,
  plural,
  problem,
  says,
  tr,
  useLanguage,
} from './texts.js';

describe('texts', () => {
  it("marks a person's amount only for the web app, which asked for it", () => {
    expect(ownAmount('12,50')).toBe('12,50');
    expect(inLanguage('pl', () => ownAmount('12,50'))).toBe('12,50');
    expect(inLanguage('pl', () => ownAmount('12,50'), true)).toBe('\uE00012,50\uE001');
  });

  it('marks the amounts of a kept sentence in any language only for the web app', () => {
    const pl = inLanguage('pl', () =>
      tr('imports.moneyDiffers', { counted: '1200.5', file: '-80', currency: 'PLN' }),
    );
    const en = inLanguage('en', () =>
      tr('imports.moneyDiffers', { counted: '7', file: '9', currency: 'USD' }),
    );
    const kept = (text: string, marked: boolean) =>
      inLanguage('en', () => markKept(text, 'imports.moneyDiffers', ['counted', 'file']), marked);
    expect(kept(pl, true)).toBe(
      'Suma operacji daje \uE0001200.5\uE001 PLN, a plik podaje saldo \uE000-80\uE001 PLN. Wyeksportuj historię od otwarcia rachunku.',
    );
    expect(kept(en, true)).toContain('\uE0007\uE001 USD');
    expect(kept(en, true)).toContain('\uE0009\uE001 USD');
    expect(kept(pl, false)).toBe(pl);
    expect(kept('Plik nie podaje waluty 12.', true)).toBe('Plik nie podaje waluty 12.');
  });

  it('fills a text with values', () => {
    expect(tr('reports.title', { year: 2026 })).toBe('Raport 2026');
    expect(tr('mail.pdfRefused', { name: 'a.pdf' })).toBe(
      'a.pdf: PDF , więc go nie czytamy. Dopisz operacje ręcznie.',
    );
  });

  it('picks the form of a word that goes with a number', () => {
    expect([1, 3, 5, 12, 22].map((n) => plural(n, 'mail.operationCount'))).toEqual([
      '1 operację',
      '3 operacje',
      '5 operacji',
      '12 operacji',
      '22 operacje',
    ]);
    expect(inLanguage('en', () => [1, 3, 22].map((n) => plural(n, 'mail.operationCount')))).toEqual([
      '1 transaction',
      '3 transactions',
      '22 transactions',
    ]);
  });

  it('gives an error a text and a code that stays the same in every language', () => {
    expect(problem('common.noLoan')).toEqual({
      message: 'Nie ma takiego kredytu.',
      code: 'common.noLoan',
    });
    expect(inLanguage('en', () => problem('common.noLoan'))).toEqual({
      message: 'There is no such loan.',
      code: 'common.noLoan',
    });
  });

  it('puts the name of the app in place of {{app}} by itself', () => {
    expect(inLanguage('en', () => tr('investments.priceOfBond'))).toContain('OpenFiorino');
    expect(inLanguage('en', () => tr('investments.priceOfBond'))).not.toContain('{{app}}');
  });

  it('speaks Polish outside any request, and the language of each one inside', async () => {
    expect(language()).toBe('pl');
    expect(locale()).toBe('pl-PL');
    const ask = (lang: 'pl' | 'en', ms: number) =>
      inLanguage(lang, async () => {
        await new Promise((r) => setTimeout(r, ms));
        return [tr('common.noLoan'), locale()];
      });
    expect(await Promise.all([ask('en', 20), ask('pl', 5), ask('en', 1), ask('pl', 15)])).toEqual([
      ['There is no such loan.', 'en-GB'],
      ['Nie ma takiego kredytu.', 'pl-PL'],
      ['There is no such loan.', 'en-GB'],
      ['Nie ma takiego kredytu.', 'pl-PL'],
    ]);
  });

  it('changes the language of a request once it is known who asks', () => {
    expect(
      inLanguage('pl', () => {
        useLanguage('en');
        return tr('common.noLoan');
      }),
    ).toBe('There is no such loan.');
    useLanguage('en');
    expect(language()).toBe('pl');
  });

  it('takes the saved choice, else the language sent, else Polish', () => {
    expect(chooseLanguage('en', 'pl')).toBe('en');
    expect(chooseLanguage('pl', 'en')).toBe('pl');
    expect(chooseLanguage('auto', 'en')).toBe('en');
    expect(chooseLanguage(null, 'en')).toBe('en');
    expect(chooseLanguage('auto', 'de')).toBe('pl');
    expect(chooseLanguage('auto', ['en'])).toBe('pl');
    expect(chooseLanguage(undefined)).toBe('pl');
  });

  it('reads a message of a schema when the data is checked, not when the schema is made', () => {
    const name = z.string().min(1, says('common.giveName'));
    const message = () => name.safeParse('').error!.issues[0]!.message;
    expect(message()).toBe(tr('common.giveName'));
    expect(inLanguage('en', message)).toBe(inLanguage('en', () => tr('common.giveName')));
    expect(inLanguage('en', message)).not.toBe(message());
  });
});
