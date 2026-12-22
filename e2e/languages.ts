import { readdirSync, readFileSync } from 'node:fs';
import type { Browser } from '@playwright/test';
import { APP_NAME } from '../apps/web/src/app/core/app-name';

type Texts = Record<string, string>;
const read = (path: string): Texts => JSON.parse(readFileSync(path, 'utf8'));
const WEB = { pl: read('apps/web/src/i18n/pl.json'), en: read('apps/web/src/i18n/en.json') };
const API = { pl: read('apps/api/src/i18n/pl.json'), en: read('apps/api/src/i18n/en.json') };

/** A text of the web app as a person reads it, with `{{app}}` filled in. */
export const say = (lang: 'pl' | 'en', key: string, params: Record<string, string> = {}) =>
  WEB[lang][key]!.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, n: string) => ({ app: APP_NAME, ...params })[n] ?? '');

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
/** Every text of a JSON file of an integration, nested ones too. */
const flat = (x: unknown): string[] =>
  typeof x === 'string' ? [x] : x && typeof x === 'object' ? Object.values(x).flatMap(flat) : [];
const INTEGRATIONS = readdirSync('integrations', { withFileTypes: true })
  .filter((d) => d.isDirectory() && !['dist', 'kit', 'node_modules'].includes(d.name))
  .flatMap((d) => {
    try {
      return [{ text: flat(JSON.parse(readFileSync(`integrations/${d.name}/en.json`, 'utf8'))).join(' ') }];
    } catch {
      return [];
    }
  });
/** English texts; those of integrations keep the names and words of a bank as the bank writes them. */
const english = all([WEB.en, API.en, ...INTEGRATIONS]);
/** Words only Polish texts of the app use; the name of the app is the same in every language. */
const POLISH = new Set(
  [...all([WEB.pl, API.pl])].filter((w) => !english.has(w) && !words(APP_NAME).includes(w)),
);
const MARKS = /[ąćęńóśźż]|ł(?<!zł)/;

/**
 * Polish words in `text` that are not among the words of `data`: what a household typed or got at its start.
 * A word with a Polish letter counts too, so a date or a number written the Polish way shows up.
 */
export function polishIn(text: string, data: string[]): string[] {
  const own = [...new Set(data.flatMap(words))];
  // A long name may be cut short, or run into the next text without a space.
  const isData = (w: string) => own.some((d) => d.startsWith(w) || w.startsWith(d));
  return [...new Set(words(text))].filter(
    (w) => !english.has(w) && (POLISH.has(w) || MARKS.test(w)) && !isData(w),
  );
}
