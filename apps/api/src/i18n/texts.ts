import pl from './pl.json' with { type: 'json' };

/** Texts the server sends to people: answers to a form, errors, reminders, notes on an import, CSV headings. */
export type TextKey = keyof typeof pl;
/** A key with a form for each number: `mail.operationCount` for `.one`, `.few` and `.many`. */
export type CountKey = TextKey extends infer K ? (K extends `${infer Base}.many` ? Base : never) : never;
type Params = Record<string, string | number | null | undefined>;

const texts: Record<string, string> = pl;
const plurals = new Intl.PluralRules('pl');

export const tr = (key: TextKey, params: Params = {}): string =>
  texts[key]!.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(params[name] ?? ''));

/** `1 operację`, `3 operacje`, `5 operacji`. */
export function plural(n: number, key: CountKey): string {
  const word = texts[`${key}.${plurals.select(n)}`] ?? texts[`${key}.many`]!;
  return `${n} ${word}`;
}

/**
 * What an exception carries: the text for a person and its key as `code`, which stays the same in every
 * language, for programs that call the API.
 */
export const problem = (code: TextKey, params?: Params) => ({ message: tr(code, params), code });
