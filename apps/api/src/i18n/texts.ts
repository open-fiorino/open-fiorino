import { AsyncLocalStorage } from 'node:async_hooks';
import en from './en.json' with { type: 'json' };
import pl from './pl.json' with { type: 'json' };

/** Texts the server sends to people: answers to a form, errors, reminders, notes on an import, CSV headings. */
export type TextKey = keyof typeof pl;
/** A key with a form for each number: `mail.operationCount` for `.one`, `.few` and `.many` (`.one`, `.other` in English). */
export type CountKey = TextKey extends infer K ? (K extends `${infer Base}.many` ? Base : never) : never;
type Params = Record<string, string | number | null | undefined>;

/** The name of the app, put in place of `{{app}}` in every text. */
export const APP_NAME = 'OpenFiorino';

export const LANGUAGES = ['pl', 'en'] as const;
export type Language = (typeof LANGUAGES)[number];
/** What a person saves: a language, or `auto` for the one their app speaks. */
export const CHOICES = ['auto', ...LANGUAGES] as const;
export type LanguageChoice = (typeof CHOICES)[number];

const TEXTS: Record<Language, Record<string, string>> = { pl, en };
const LOCALES: Record<Language, string> = { pl: 'pl-PL', en: 'en-GB' };
const PLURALS = { pl: new Intl.PluralRules('pl'), en: new Intl.PluralRules('en') };

const current = new AsyncLocalStorage<{ language: Language; marked?: boolean }>();

/** The header in which the web app sends the language it speaks; the browser's `Accept-Language` is not used. */
export const SENT_LANGUAGE = 'x-language';

export const isLanguage = (x: unknown): x is Language => LANGUAGES.includes(x as Language);

/**
 * The language of a request: the saved choice, else the one the app sends, else Polish. Work without an app
 * (agents, background checks) passes the language last used instead of `sent`.
 */
export const chooseLanguage = (saved: LanguageChoice | null | undefined, sent?: unknown): Language =>
  saved && saved !== 'auto' ? saved : isLanguage(sent) ? sent : 'pl';

/** The language of the work in progress; Polish outside any. */
export const language = (): Language => current.getStore()?.language ?? 'pl';

/** For `Intl` formats: `pl-PL` or `en-GB`. */
export const locale = (): string => LOCALES[language()];

/** Runs `work` in `lang`, also after every wait inside it; parallel runs never share it. `marked`: see `ownAmount`. */
export const inLanguage = <T>(lang: Language, work: () => T, marked = false): T =>
  current.run({ language: lang, marked }, work);

/** The header in which the web app asks for marked amounts, so it can hide them. */
export const SENT_AMOUNTS = 'x-amounts';

/**
 * A person's amount inside a sentence: marked for the web app, which shows it or puts `•••` in its place, and plain
 * for everyone else (agents, e-mails, files). Public numbers such as quotes and legal limits are never marked.
 */
export const ownAmount = (text: string): string =>
  current.getStore()?.marked ? `\uE000${text}\uE001` : text;

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const PARAM = /\{\{(\w+)\}\}/g;

function pattern(template: string): RegExp {
  const seen = new Set<string>();
  const parts = template.split(/\{\{(\w+)\}\}/).map((part, i) => {
    if (i % 2 === 0) return escape(part);
    if (seen.has(part)) return `\\k<${part}>`;
    seen.add(part);
    return `(?<${part}>.*?)`;
  });
  return new RegExp(`^${parts.join('')}$`, 's');
}

/**
 * A kept sentence of `key`, in any language, with its `amounts` marked as `ownAmount` does. Sentences are kept
 * plain, because agents, e-mails and files read them too; another sentence stays as it is.
 */
export function markKept(text: string, key: TextKey, amounts: readonly string[]): string {
  if (!current.getStore()?.marked) return text;
  for (const lang of LANGUAGES) {
    const template = TEXTS[lang][key] ?? pl[key];
    const groups = pattern(template).exec(text)?.groups;
    if (groups)
      return template.replace(PARAM, (_, name: string) =>
        amounts.includes(name) ? ownAmount(groups[name] ?? '') : (groups[name] ?? ''),
      );
  }
  return text;
}

/** Changes the language of the work in progress, once it is known who asks. */
export function useLanguage(lang: Language): void {
  const store = current.getStore();
  if (store) store.language = lang;
}

export const tr = (key: TextKey, params: Params = {}): string => {
  const values: Params = { app: APP_NAME, ...params };
  return (TEXTS[language()][key] ?? pl[key]).replace(/\{\{(\w+)\}\}/g, (_, name: string) =>
    String(values[name] ?? ''),
  );
};

/** `1 operację`, `3 operacje`, `5 operacji`; in English `1 transaction`, `3 transactions`. */
export function plural(n: number, key: CountKey): string {
  const lang = language();
  const texts = TEXTS[lang];
  const word =
    texts[`${key}.${PLURALS[lang].select(n)}`] ?? texts[`${key}.many`] ?? texts[`${key}.other`] ?? '';
  return `${n} ${word}`;
}

/** A message of a zod schema, read when a request is checked, so it follows the language of that request. */
export const says = (key: TextKey, params?: Params) => ({ error: () => tr(key, params) });

/**
 * What an exception carries: the text for a person and its key as `code`, which stays the same in every
 * language, for programs that call the API.
 */
export const problem = (code: TextKey, params?: Params) => ({ message: tr(code, params), code });
