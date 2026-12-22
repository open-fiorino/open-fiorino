/**
 * The app was called by a working name before OpenFiorino. It may stay only as the Polish common noun, in
 * the guide for moving an old installation, and in tests of access keys made before the change.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

// Built from parts, so this file does not hold the word it looks for.
const OLD = new RegExp(['bil', 'ans'].join(''), 'i');
const ALLOWED = [
  { file: 'apps/web/src/i18n/pl.json', line: /^\s*"envelopes\.balance": "[a-z]+",$/ },
  { file: 'e2e/mcp.spec.ts', line: new RegExp(`${OLD.source}_\\$\\{`) },
];
/** Links to the guide for moving. */
const LINK = new RegExp(`#moving-from-${OLD.source}\\)`, 'g');
const MOVING = { file: 'docs/administration.md', heading: /^## Moving from / };

const files = execFileSync('git', ['ls-files', '-z'], { encoding: 'utf8' }).split('\0').filter(Boolean);
const found = [];
for (const file of files) {
  if (OLD.test(file)) found.push(`${file}: rename the file`);
  let text;
  try {
    text = readFileSync(file, 'utf8');
  } catch {
    continue;
  }
  if (text.includes('\0')) continue;
  let moving = false;
  text.split('\n').forEach((line, i) => {
    if (file === MOVING.file && line.startsWith('## ')) moving = MOVING.heading.test(line);
    if (!OLD.test(line.replaceAll(LINK, '')) || moving) return;
    if (ALLOWED.some((a) => a.file === file && a.line.test(line))) return;
    found.push(`${file}:${i + 1}: the app is called OpenFiorino (docs/decisions.md)`);
  });
}

if (found.length) {
  console.error(found.join('\n'));
  process.exit(1);
}
