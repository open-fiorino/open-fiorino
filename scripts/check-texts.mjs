/**
 * Texts people read live in `src/i18n/pl.json` of each app. This finds keys that are missing or left over,
 * and Polish typed into the code.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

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
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
