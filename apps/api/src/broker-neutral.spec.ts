import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { expect, it } from 'vitest';

const ROOT = join(import.meta.dirname, '../../..');
const SCANNED = ['apps/api/src', 'apps/api/migrations', 'apps/web/src'];

/** Where XTB may be named: its adapter, its test helpers, and the one list of brokers. */
const ALLOWED_FILES = [
  /^apps\/api\/src\/imports\/adapters\/xtb\//,
  /^apps\/api\/src\/testing\//,
  /\.spec\.ts$/,
  /^apps\/api\/src\/investments\/brokers\.ts$/,
  /^apps\/api\/src\/imports\/adapters\/index\.ts$/,
  /^apps\/api\/migrations\/(002_investments|202612221320_mail|202612221447_any_broker)\.sql$/,
];

/** Lines that name XTB as an example or mean an XTB file, not as the only broker. */
const ALLOWED_LINES = [
  /np\. xtb\.com|np\. XTB|Na przykład XTB|xtb\.example|`jan@xtb\.com`/,
  /plik XTB, Bossy/,
  /PDF z XTB \(potwierdzenie transakcji\)/,
];

function* files(dir: string): Generator<string> {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, e.name);
    if (e.isDirectory()) yield* files(path);
    else if (/\.(ts|html|sql)$/.test(e.name)) yield path;
  }
}

it('names XTB only in its adapter, its tests and examples', () => {
  const found: string[] = [];
  for (const dir of SCANNED) {
    for (const path of files(join(ROOT, dir))) {
      const rel = relative(ROOT, path).replaceAll('\\', '/');
      if (ALLOWED_FILES.some((r) => r.test(rel))) continue;
      readFileSync(path, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (/xtb|xstation/i.test(line) && !ALLOWED_LINES.some((r) => r.test(line))) {
            found.push(`${rel}:${i + 1}: ${line.trim()}`);
          }
        });
    }
  }
  expect(found).toEqual([]);
});
