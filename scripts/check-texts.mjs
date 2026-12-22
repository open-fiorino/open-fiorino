/**
 * Texts people read live in `src/i18n/pl.json` of each app. This finds keys that are missing or left over,
 * and Polish typed into the code. The English texts of the web app and of the integrations must match the Polish.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { INTEGRATIONS, textProblems } from '../integrations/dist/index.js';

const APPS = [
  { dir: 'apps/web/src', texts: 'apps/web/src/i18n/pl.json' },
  { dir: 'apps/api/src', texts: 'apps/api/src/i18n/pl.json' },
];
/**
 * Polish that is data, not a text of the app: words that banks, brokers and people write in their files, names
 * of the first categories, the model that stands in for a real one in tests, and addresses from before.
 */
const POLISH_DATA =
  /old-address\.ts$|\/ui\/format\.ts$|\/testing\/|\/parsers\/|\/adapters\/|(bank|envelopes|savings)\/engine\.ts$|tax\/relief\.ts$|investments\/brokers\.ts$|fake-model\.ts$/;

/** An attribute people read, typed in a template; Polish without its own letters shows up here. */
const TYPED =
  /\s(data-label|label|heading|lead|hint|placeholder|aria-label|(value|part|rest|compare|previous|reference)Name)="[A-Za-z]/;

/** Words replaced by plain ones; `shell.also…` holds what the search still understands. */
const REPLACED = /walor(?!yz)|feedback|zaawansowane filtry|pobierz json|odchyleni|\btoken/i;
/** The one place that says how other programs call an access key. */
const EXPLAINS = /^settings\.withToken$|^shell\.also/;

const problems = [];
for (const { dir, texts } of APPS) {
  const all = JSON.parse(readFileSync(texts, 'utf8'));
  const known = Object.keys(all);
  for (const [key, text] of Object.entries(all))
    if (REPLACED.test(text) && !EXPLAINS.test(key))
      problems.push(`${texts}: ${key} uses a word replaced by a plainer one`);
  const files = readdirSync(dir, { recursive: true })
    .map((f) => join(dir, String(f)))
    .filter((f) => /\.(ts|html)$/.test(f) && !/\.spec\.ts$/.test(f));
  const code = files.map((f) => ({ file: f, text: readFileSync(f, 'utf8') }));

  const namespaces = new Set(known.map((k) => k.split('.')[0]));
  const used = new Set();
  for (const { file, text } of code) {
    for (const [, key] of text.matchAll(/['"`]([a-z]\w*(?:\.\w+)+)['"`]/g))
      if (namespaces.has(key.split('.')[0])) used.add(key);
    for (const [, key] of text.matchAll(/(?:\b(?:tr|problem)\(|\{\{ )'([^']+)'(?=[,)]| \| transloco)/g))
      if (!known.includes(key) && !known.includes(`${key}.many`))
        problems.push(`${file}: no text for ${key}`);
    if (!POLISH_DATA.test(file))
      text.split('\n').forEach((line, i) => {
        const bare = line.replace(/\/\/.*|\/\*.*|^\s*\*.*|<!--.*/, '');
        if (/[ąćęłńóśźż]/i.test(bare) || TYPED.test(bare))
          problems.push(`${file}:${i + 1}: put this text in ${texts}`);
      });
  }
  for (const key of known)
    if (!used.has(key) && !used.has(key.replace(/\.(one|few|many|other)$/, '')))
      problems.push(`${texts}: ${key} is not used`);
}
/**
 * Each other language of an app has every text of `pl.json`, with the same `{{values}}` (`{{app}}` is free), a form
 * for every number its plural rules know, and the name of the app only through `{{app}}`.
 */
const APP_NAME = /APP_NAME = '([^']+)'/.exec(readFileSync('apps/api/src/i18n/texts.ts', 'utf8'))[1];
/**
 * Words of a bank's file or site, quoted, names with Polish letters a text in another language may hold, and `zł`,
 * which follows an amount in every language.
 */
const KEPT = /"[^"]*"|„[^”]*”|(?<!\p{L})(?:Łódź|Kraków|Gdańsk|Poznań|Mały ZUS Plus|zł)(?![\p{L}])/gu;
const PLURAL = /\.(zero|one|two|few|many|other)$/;
const formsOf = (lang) => {
  const rules = new Intl.PluralRules(lang);
  return [...new Set(Array.from({ length: 200 }, (_, n) => rules.select(n)))];
};
const valuesOf = (text) =>
  [...new Set([...text.matchAll(/\{\{\s*(\w+)\s*\}\}/g)].map((m) => m[1]))]
    .filter((v) => v !== 'app')
    .sort()
    .join(',');
const byBase = (all, counted) => {
  const out = new Map();
  for (const [key, text] of Object.entries(all)) {
    const counts = PLURAL.test(key) && counted.has(key.replace(PLURAL, ''));
    const base = counts ? key.replace(PLURAL, '') : key;
    const entry = out.get(base) ?? { forms: [], values: new Set() };
    if (counts) entry.forms.push(PLURAL.exec(key)[1]);
    entry.values.add(valuesOf(text));
    out.set(base, entry);
  }
  return out;
};
for (const { texts } of APPS) {
  const folder = dirname(texts);
  const first = JSON.parse(readFileSync(texts, 'utf8'));
  const counted = new Set(Object.keys(first).flatMap((k) => (k.endsWith('.many') ? [k.slice(0, -5)] : [])));
  const base = byBase(first, counted);
  for (const file of readdirSync(folder).filter((f) => /^[a-z]{2}\.json$/.test(f))) {
    const lang = file.slice(0, 2);
    const path = join(folder, file);
    const all = JSON.parse(readFileSync(path, 'utf8'));
    const own = byBase(all, counted);
    for (const [key, { forms, values }] of base) {
      const mine = own.get(key);
      if (!mine) {
        problems.push(`${path}: no text for ${key}`);
        continue;
      }
      if (forms.length)
        for (const form of formsOf(lang))
          if (!mine.forms.includes(form)) problems.push(`${path}: ${key} has no form .${form}`);
      if ([...values, ...mine.values].some((v) => v !== [...values][0]))
        problems.push(`${path}: ${key} has other {{values}} than ${texts}`);
    }
    for (const key of own.keys()) if (!base.has(key)) problems.push(`${path}: ${key} is not in ${texts}`);
    if (lang !== 'pl')
      for (const [key, text] of Object.entries(all)) {
        if (text.includes(APP_NAME)) problems.push(`${path}: ${key} names the app; write {{app}}`);
        if (/[ąćęłńóśźż]/i.test(text.replace(KEPT, ''))) problems.push(`${path}: ${key} has Polish letters`);
      }
  }
}
for (const integration of INTEGRATIONS)
  problems.push(...textProblems(integration).map((p) => `integrations/${p}`));

if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
