import type { HttpInterceptorFn } from '@angular/common/http';
import type { EnvironmentProviders } from '@angular/core';
import {
  DefaultTranspiler,
  provideTransloco,
  provideTranslocoTranspiler,
  type Translation,
  type TranslocoLoader,
  type TranspileParams,
} from '@jsverse/transloco';
import { of } from 'rxjs';
import type pl from '../../i18n/pl.json';
import { APP_NAME } from './app-name';

/**
 * Every text of the app, by a key like `loans.addLoan`; `pl.json` is the one every language follows. A key with
 * a form for each number has the forms of its language: `one`, `few` and `many` in Polish, `one` and `other` in
 * English.
 */
type Texts = typeof pl;
export type TextKey = keyof Texts;
/** A key with a form for each number: `loans.monthCount` for `.one`, `.few` and `.many`. */
export type CountKey = TextKey extends infer K ? (K extends `${infer Base}.many` ? Base : never) : never;
export type TextParams = Record<string, string | number | null | undefined>;

/** To add a language, translate `pl.json` into a file beside it and name it here with its locale. */
const LANGUAGES = {
  pl: { load: () => import('../../i18n/pl.json'), locale: 'pl-PL' },
  en: { load: () => import('../../i18n/en.json'), locale: 'en-GB' },
} satisfies Record<string, { load: () => Promise<{ default: Record<string, string> }>; locale: string }>;
export type Language = keyof typeof LANGUAGES;
/** What a person saves in the profile: a language, or `auto` for the one of the browser. */
export type LanguageChoice = 'auto' | Language;
export const LANGUAGE_CHOICES: readonly LanguageChoice[] = ['auto', 'pl', 'en'];

let language: Language = 'pl';
let region = LANGUAGES.pl.locale;
let texts: Record<string, string> = {};
let plurals = new Intl.PluralRules(language);
let app = APP_NAME;

const isLanguage = (x: string): x is Language => x in LANGUAGES;
const base = (tag: string) => tag.split('-')[0]!.toLowerCase();

/** The saved choice; on `auto` the first language of the browser's list the app knows, else English. */
export function pickLanguage(browser: readonly string[], saved?: LanguageChoice | null): Language {
  if (saved && saved !== 'auto') return saved;
  return browser.map(base).find(isLanguage) ?? 'en';
}

/** English is written as the reader's English region writes it (`en-US`), else as in Great Britain. */
export function localeOf(lang: Language, browser: readonly string[]): string {
  const own = browser.find((tag) => base(tag) === lang && tag.includes('-'));
  if (lang !== 'en' || !own) return LANGUAGES[lang].locale;
  try {
    return Intl.getCanonicalLocales(own)[0]!;
  } catch {
    return LANGUAGES[lang].locale;
  }
}

/**
 * Loads the texts. It runs before the rest of the app is imported (`main.ts`), so a label may also stand in a
 * constant of a module. `name` fills `{{app}}`; only a test gives another one.
 */
export async function useLanguage(
  next: Language,
  name = APP_NAME,
  at = LANGUAGES[next].locale,
): Promise<void> {
  texts = (await LANGUAGES[next].load()).default;
  language = next;
  region = at;
  plurals = new Intl.PluralRules(next);
  app = name;
}

let first: Promise<unknown> | undefined;

/**
 * Before the app starts: asks who is signed in and loads the texts in their language, so no text ever shows in
 * another one first. Without a session the browser decides.
 */
export async function startLanguage(): Promise<void> {
  const browser = navigator.languages;
  const guess = pickLanguage(browser);
  // The likely texts load while the server answers.
  void LANGUAGES[guess].load();
  first = fetch('/api/auth/me', { headers: { 'X-Language': guess } })
    // The body is read also when signed out, so the request ends.
    .then(async (r) => {
      const body: unknown = await r.json().catch(() => null);
      return r.ok ? body : null;
    })
    .catch(() => null);
  const user = (await first) as { language?: LanguageChoice } | null;
  const lang = pickLanguage(browser, user?.language);
  document.documentElement.lang = lang;
  await useLanguage(lang, APP_NAME, localeOf(lang, browser));
}

/** The answer `startLanguage` got, once, so the app does not ask again. */
export function firstAnswer<T>(): Promise<T | null> | undefined {
  const answer = first as Promise<T | null> | undefined;
  first = undefined;
  return answer;
}

/** The language the person's choice and browser give, when it is not the one the texts are in. */
export function otherLanguage(saved?: LanguageChoice | null): Language | null {
  const want = pickLanguage(navigator.languages, saved);
  return want === language ? null : want;
}

/** The language the texts are in now. */
export const spoken = (): Language => language;

/** `pl-PL`, `en-GB` or `en-US`: how numbers and dates are written in the language of the texts. */
export const locale = (): string => region;

/** A text for code; a template uses the `transloco` pipe with the same keys. */
export function tr(key: TextKey, params: TextParams = {}): string {
  const text: string = texts[key] ?? key;
  const all: TextParams = { app, ...params };
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) => String(all[name] ?? ''));
}

/** The form of a word that goes with a number: `3` and `loans.monthCount` give `miesiące`. */
export function wordFor(n: number, key: CountKey): string {
  const form = [plurals.select(n), 'other', 'many'].find((f) => `${key}.${f}` in texts) ?? 'many';
  return tr(`${key}.${form}` as TextKey);
}

/** Tells the server which language the app speaks, so its answers come in the same one. */
export const languageInterceptor: HttpInterceptorFn = (req, next) =>
  next(req.url.startsWith('/api/') ? req.clone({ setHeaders: { 'X-Language': language } }) : req);

class Loader implements TranslocoLoader {
  getTranslation = () => of(texts as Translation);
}

/** Fills `{{app}}` in templates, so no caller passes it. */
class Transpiler extends DefaultTranspiler {
  override transpile(p: TranspileParams) {
    return super.transpile({ ...p, params: { app, ...p.params } });
  }
}

export const provideTexts = (): EnvironmentProviders[] => [
  ...provideTransloco({
    config: {
      availableLangs: Object.keys(LANGUAGES),
      defaultLang: language,
      prodMode: true,
      missingHandler: { logMissingKey: true },
    },
    loader: Loader,
  }),
  provideTranslocoTranspiler(Transpiler),
];
