/**
 * Breaks one engine on purpose, one small change at a time, and lists the changes its tests miss.
 * Usage: npm run mutate -- apps/api/src/tax/engine.ts [more engines]
 * A surviving change is either a missing test or a change that cannot alter any result.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { relative, resolve } from 'node:path';

const SWAPS = [
  [' <= ', ' < '],
  [' < ', ' <= '],
  [' >= ', ' > '],
  [' > ', ' >= '],
  [' === ', ' !== '],
  [' !== ', ' === '],
  [' && ', ' || '],
  [' || ', ' && '],
  [' ?? ', ' || '],
  [' + ', ' - '],
  [' - ', ' + '],
  [' * ', ' / '],
  [' / ', ' * '],
  ['Math.max(', 'Math.min('],
  ['Math.min(', 'Math.max('],
  ['Math.round(', 'Math.trunc('],
  ['Math.floor(', 'Math.ceil('],
  ['Math.ceil(', 'Math.floor('],
  ['Math.abs(', '('],
  ['round2(', '('],
  ['true', 'false'],
  ['false', 'true'],
  ['if (', 'if (!'],
];

const root = resolve(import.meta.dirname, '..');
const skip = (line) => /^\s*(\/\/|\*|\/\*|import |export (interface|type)|[a-zA-Z]+\??: [^=]+;$)/.test(line);

function mutants(lines) {
  const out = [];
  lines.forEach((line, i) => {
    if (skip(line)) return;
    for (const [from, to] of SWAPS) {
      let at = line.indexOf(from);
      while (at !== -1) {
        out.push({
          line: i,
          text: line.slice(0, at) + to + line.slice(at + from.length),
          was: from,
          now: to,
        });
        at = line.indexOf(from, at + 1);
      }
    }
    for (const m of line.matchAll(/(?<![\w.'"-])(\d+(?:\.\d+)?)(?![\w.'"])/g)) {
      const n = Number(m[1]);
      const text = line.slice(0, m.index) + String(n + 1) + line.slice(m.index + m[1].length);
      out.push({ line: i, text, was: m[1], now: String(n + 1) });
    }
  });
  return out;
}

const files = process.argv.slice(2);
if (!files.length) {
  console.error('Usage: npm run mutate -- <engine.ts> [...]');
  process.exit(2);
}
let survived = 0;
for (const file of files) {
  const path = resolve(root, file);
  const app = relative(root, path).split('/').slice(0, 2).join('/');
  const original = readFileSync(path, 'utf8');
  const lines = original.split('\n');
  const all = mutants(lines);
  const alive = [];
  const restore = () => writeFileSync(path, original);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => (restore(), process.exit(130)));
  try {
    for (const m of all) {
      writeFileSync(path, lines.map((l, i) => (i === m.line ? m.text : l)).join('\n'));
      // A change can turn a loop endless; `timeout` ends the whole test process group, and a hang counts as caught.
      const run = spawnSync(
        'timeout',
        ['-k', '5', '120', 'npx', 'vitest', 'related', path, '--run', '--bail=1', '--reporter=dot'],
        { cwd: resolve(root, app), stdio: 'ignore' },
      );
      if (run.status === 0) alive.push(m);
    }
  } finally {
    restore();
  }
  survived += alive.length;
  console.log(`${file}: ${all.length - alive.length} of ${all.length} changes caught`);
  for (const m of alive)
    console.log(`  ${file}:${m.line + 1}  ${m.was.trim()} -> ${m.now.trim()}  ${lines[m.line].trim()}`);
}
process.exit(survived ? 1 : 0);
