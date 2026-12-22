import type { HttpInterceptorFn } from '@angular/common/http';
import type { Provider } from '@angular/core';
import { provideTransloco, type Translation, type TranslocoLoader } from '@jsverse/transloco';
import { of } from 'rxjs';
import type pl from '../../i18n/pl.json';

/** Every text of the app, by a key like `loans.addLoan`; `pl.json` is the one every language follows. */
type Texts = typeof pl;
export type TextKey = keyof Texts;
/** A key with a form for each number: `loans.monthCount` for `.one`, `.few` and `.many`. */
export type CountKey = TextKey extends infer K ? (K extends `${infer Base}.many` ? Base : never) : never;
export type TextParams = Record<string, string | number | null | undefined>;

/** To add a language, copy `pl.json`, translate it and name it here. */
const LANGUAGES = {
  pl: () => import('../../i18n/pl.json'),
} satisfies Record<string, () => Promise<{ default: Texts }>>;
export type Language = keyof typeof LANGUAGES;

let language: Language = 'pl';
let texts: Partial<Texts> = {};
let plurals = new Intl.PluralRules(language);

/**
 * Loads the texts. It runs before the rest of the app is imported (`main.ts`), so a label may also stand in a
 * constant of a module.
 */
export async function useLanguage(next: Language): Promise<void> {
  texts = (await LANGUAGES[next]()).default;
  language = next;
  plurals = new Intl.PluralRules(next);
}

/** A text for code; a template uses the `transloco` pipe with the same keys. */
export function tr(key: TextKey, params: TextParams = {}): string {
  const text: string = texts[key] ?? key;
  return text.replace(/\{\{\s*(\w+)\s*\}\}/g, (_, name: string) => String(params[name] ?? ''));
}

/** The form of a word that goes with a number: `3` and `loans.monthCount` give `miesiące`. */
export function wordFor(n: number, key: CountKey): string {
  const form = plurals.select(n);
  const exact = `${key}.${form}`;
  return tr((exact in texts ? exact : `${key}.many`) as TextKey);
}

/** Tells the server which language the app speaks, so its answers come in the same one. */
export const languageInterceptor: HttpInterceptorFn = (req, next) =>
  next(req.url.startsWith('/api/') ? req.clone({ setHeaders: { 'X-Language': language } }) : req);

class Loader implements TranslocoLoader {
  getTranslation = () => of(texts as Translation);
}

export const provideTexts = (): Provider[] => [
  provideTransloco({
    config: {
      availableLangs: Object.keys(LANGUAGES),
      defaultLang: language,
      prodMode: true,
      missingHandler: { logMissingKey: true },
    },
    loader: Loader,
  }),
];
