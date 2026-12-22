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

let language: Language = 'pl';
let texts: Record<string, string> = {};
let plurals = new Intl.PluralRules(language);
let app = APP_NAME;

/**
 * Loads the texts. It runs before the rest of the app is imported (`main.ts`), so a label may also stand in a
 * constant of a module. `name` fills `{{app}}`; only a test gives another one.
 */
export async function useLanguage(next: Language, name = APP_NAME): Promise<void> {
  texts = (await LANGUAGES[next].load()).default;
  language = next;
  plurals = new Intl.PluralRules(next);
  app = name;
}

/** `pl-PL` or `en-GB`: how numbers and dates are written in the language of the texts. */
export const locale = (): string => LANGUAGES[language].locale;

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
