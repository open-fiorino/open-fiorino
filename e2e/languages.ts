import { readFileSync } from 'node:fs';
import type { Browser } from '@playwright/test';

type Texts = Record<string, string>;
const read = (path: string): Texts => JSON.parse(readFileSync(path, 'utf8'));
const WEB = { pl: read('apps/web/src/i18n/pl.json'), en: read('apps/web/src/i18n/en.json') };
const API = { pl: read('apps/api/src/i18n/pl.json'), en: read('apps/api/src/i18n/en.json') };

/** A text of the web app as a person reads it, with `{{app}}` filled in. */
export const say = (lang: 'pl' | 'en', key: string, params: Record<string, string> = {}) =>
  WEB[lang][key]!.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, n: string) => ({ app: 'Bilans', ...params })[n] ?? '');

/** A browser whose list of languages is `languages`, first one first. */
export async function browserIn(browser: Browser, baseURL: string, languages: string[]) {
  const context = await browser.newContext({ baseURL, locale: languages[0] });
  if (languages.length > 1)
    await context.addInitScript((list) => {
      Object.defineProperty(navigator, 'languages', { get: () => list });
    }, languages);
  return context;
}

const words = (text: string) =>
  text
    .replace(/\{\{\s*\w+\s*\}\}/g, ' ')
    .toLowerCase()
    .match(/\p{L}{3,}/gu) ?? [];
const all = (texts: Texts[]) => new Set(texts.flatMap((t) => Object.values(t).flatMap(words)));
const english = all([WEB.en, API.en]);
/** Words only Polish texts of the app use; `bilans` is the name of the app in every language. */
const POLISH = new Set([...all([WEB.pl, API.pl])].filter((w) => !english.has(w) && w !== 'bilans'));
const MARKS = /[ąćęńóśźż]|ł(?<!zł)/;

/**
 * Polish words in `text` that are not among the words of `data`: what a household typed or got at its start.
 * A word with a Polish letter counts too, so a date or a number written the Polish way shows up.
 */
export function polishIn(text: string, data: string[]): string[] {
  const own = new Set(data.flatMap(words));
  return [...new Set(words(text))].filter((w) => !own.has(w) && (POLISH.has(w) || MARKS.test(w)));
}
