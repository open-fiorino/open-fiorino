/**
 * Runs the unit tests and the browser tests and says which lines of each app ran in any of them, by file. Takes a
 * few minutes and leaves a normal build behind. Usage: npm run coverage:all [-- --report] (only counts again).
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

/** Percent of lines each app must keep: a point below what was measured. */
const FLOORS = { api: 97.9, web: 96.4 };
/** Files with most lines that never ran are listed, so many of them. */
const LISTED = 10;

const root = resolve(import.meta.dirname, '..');
const at = (...p) => join(root, ...p);
const run = (command, args, env = {}) =>
  execFileSync(command, args, { cwd: root, stdio: 'inherit', env: { ...process.env, ...env } });

if (!process.argv.includes('--report')) {
  rmSync(at('coverage'), { recursive: true, force: true });
  run('node', ['scripts/coverage.mjs', '--lines']);
  run('npm', ['run', 'build']);
  run('npm', ['run', 'build', '-w', 'web', '--', '--source-map']);
  run('node', ['scripts/compress-web.mjs']);
  run('npx', ['playwright', 'test', '--config', 'playwright.coverage.config.ts', '--trace', 'off']);
}

/** Lines of a source file that hold code, with whether any test ran them. */
const files = new Map();
const mark = (file, line, ran) => {
  const lines = files.get(file) ?? files.set(file, new Map()).get(file);
  lines.set(line, lines.get(line) || ran);
};

/** Statements and functions of a file with how often unit tests ran them, for `throughout`. */
const pieces = new Map();
// Unit tests: vitest says it by statements of the source.
for (const report of ['apps/api/coverage/coverage-final.json', 'apps/web/coverage/web/coverage-final.json'])
  for (const [file, c] of Object.entries(JSON.parse(readFileSync(at(report), 'utf8')))) {
    for (const [id, where] of Object.entries(c.statementMap)) mark(file, where.start.line, c.s[id] > 0);
    pieces.set(
      file,
      [
        ...Object.entries(c.statementMap).map(([id, w]) => [w.start.line, w.end.line, c.s[id]]),
        ...Object.entries(c.fnMap).map(([id, { loc }]) => [loc.start.line, loc.end.line, c.f[id]]),
      ].toSorted((a, b) => a[1] - a[0] - (b[1] - b[0])),
    );
  }

const DIGITS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
/** Calls back with every place of a built file that has a place in a source. */
function eachMapping(map, call) {
  let [source, line] = [0, 0];
  map.mappings.split(';').forEach((group, row) => {
    let column = 0;
    for (const segment of group ? group.split(',') : []) {
      const fields = [];
      let [value, shift] = [0, 0];
      for (const c of segment) {
        const digit = DIGITS.indexOf(c);
        value += (digit & 31) << shift;
        shift += 5;
        if (digit & 32) continue;
        fields.push(value & 1 ? -(value >> 1) : value >> 1);
        [value, shift] = [0, 0];
      }
      column += fields[0];
      if (fields.length < 4) continue;
      source += fields[1];
      line += fields[2];
      call(row, column, map.sources[source], line + 1);
    }
  });
}

/** Turns the characters of a built file that ran into lines of its sources. */
function built(file, ran) {
  if (!existsSync(`${file}.map`)) return;
  const map = JSON.parse(readFileSync(`${file}.map`, 'utf8'));
  const starts = [0];
  const code = readFileSync(file, 'utf8');
  for (let i = code.indexOf('\n'); i >= 0; i = code.indexOf('\n', i + 1)) starts.push(i + 1);
  const base = resolve(dirname(file), map.sourceRoot ?? '');
  eachMapping(map, (row, column, name, line) => {
    // The build of Angular names sources from a folder of its own.
    const web = /^(?:\.\.\/)*(src\/.+)$/.exec(name)?.[1];
    const source = [resolve(base, name), ...(web ? [at('apps/web', web)] : [])].find(
      (s) => /\/apps\/\w+\/src\//.test(s) && existsSync(s),
    );
    if (source) mark(source, line, ran[starts[row] + column] === 1);
  });
}

const merge = (into, bytes) => {
  if (!into) return bytes;
  for (let i = 0; i < bytes.length; i++) if (bytes[i]) into[i] = 1;
  return into;
};

// Pages: bytes written by `e2e/coverage.ts`, a folder for each worker.
const pages = new Map();
for (const worker of readdirSync(at('coverage/browser')))
  for (const name of readdirSync(at('coverage/browser', worker)))
    pages.set(
      name,
      merge(pages.get(name), new Uint8Array(readFileSync(at('coverage/browser', worker, name)))),
    );
for (const [name, ran] of pages) built(at('apps/web/dist/web/browser', name), ran);

// Servers: what Node itself writes, a file for each time a server stopped.
const servers = new Map();
for (const name of readdirSync(at('coverage/server'))) {
  for (const script of JSON.parse(readFileSync(at('coverage/server', name), 'utf8')).result) {
    if (!script.url.startsWith('file://') || !script.url.includes('/apps/api/dist/')) continue;
    const file = new URL(script.url).pathname;
    const now = new Uint8Array(readFileSync(file, 'utf8').length);
    for (const f of script.functions)
      for (const r of f.ranges) now.fill(r.count ? 1 : 0, r.startOffset, r.endOffset);
    servers.set(file, merge(servers.get(file), now));
  }
}
for (const [file, ran] of servers) built(file, ran);

/** The build tells of every line of a long statement, a unit test only of its first: the smallest piece around says. */
function throughout(file, lines) {
  for (const [line, ran] of lines) {
    const around = ran ? undefined : pieces.get(file)?.find(([from, to]) => from <= line && line <= to);
    if (around?.[2]) lines.set(line, true);
  }
}
for (const [file, lines] of files) throughout(file, lines);

/** Lines that say nothing on their own: brackets, imports, comments. */
const EMPTY = /^\s*([\])}>;,(`]*|import .*|\} from .*|\/\/.*|\/?\*.*)\s*$/;
const rows = [];
for (const [file, lines] of files) {
  const name = relative(root, file);
  if (/\.spec\.ts$|\/testing\/|test-setup/.test(name) || !existsSync(file)) continue;
  const text = readFileSync(file, 'utf8').split('\n');
  const code = [...lines].filter(([n]) => text[n - 1] !== undefined && !EMPTY.test(text[n - 1]));
  rows.push({
    app: name.split('/')[1],
    name,
    all: code.length,
    missed: code
      .filter(([, ran]) => !ran)
      .map(([n]) => n)
      .sort((a, b) => a - b),
  });
}

/** `12-15, 20` */
const spans = (lines) =>
  lines
    .reduce((out, n) => {
      const last = out.at(-1);
      if (last && n - last[1] <= 1) last[1] = n;
      else out.push([n, n]);
      return out;
    }, [])
    .map(([a, b]) => (a === b ? `${a}` : `${a}-${b}`))
    .join(', ');

let low = false;
for (const [app, floor] of Object.entries(FLOORS)) {
  const mine = rows.filter((r) => r.app === app);
  const all = mine.reduce((s, r) => s + r.all, 0);
  const missed = mine.reduce((s, r) => s + r.missed.length, 0);
  const share = (100 * (all - missed)) / all;
  console.log(`\n${app}`);
  for (const r of mine.toSorted((a, b) => a.name.localeCompare(b.name)))
    console.log(`${((100 * (r.all - r.missed.length)) / (r.all || 1)).toFixed(0).padStart(4)}%  ${r.name}`);
  console.log(`\n${app}: ${share.toFixed(1)}% of ${all} lines, the floor is ${floor}%`);
  if (share < floor) low = true;
}
console.log(`\nMost lines that no test ran:`);
for (const r of rows.toSorted((a, b) => b.missed.length - a.missed.length).slice(0, LISTED))
  console.log(`${String(r.missed.length).padStart(4)}  ${r.name}: ${spans(r.missed)}`);

if (!process.argv.includes('--report')) run('npm', ['run', 'build']);
if (low) {
  console.error('\nBelow the floor.');
  process.exit(1);
}
