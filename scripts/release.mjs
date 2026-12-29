// `npm run release -- minor`: gets the next version ready, in one commit. Also patch, major or a number such as 0.2.0.
// It moves "Unreleased" of CHANGELOG.md under the number and raises package.json. Nothing is published here: that is
// done on GitHub, once the checks of this commit pass on `main` (.github/workflows/release.yml).
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { partOf } from './changelog.mjs';

const KINDS = ['major', 'minor', 'patch'];
const NUMBER = /^\d+\.\d+\.\d+$/;

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const stop = (why) => {
  console.error(why);
  process.exit(1);
};
const numbers = (version) => version.split('.').map(Number);
const higher = (a, b) => {
  const [x, y] = [numbers(a), numbers(b)];
  const at = x.findIndex((n, i) => n !== y[i]);
  return at >= 0 && x[at] > y[at];
};
const raised = (version, kind) => {
  const at = KINDS.indexOf(kind);
  return numbers(version)
    .map((n, i) => (i < at ? n : i === at ? n + 1 : 0))
    .join('.');
};

const asked = process.argv[2] ?? '';
if (!KINDS.includes(asked) && !NUMBER.test(asked))
  stop('Say what changes: npm run release -- patch, minor, major, or a number such as 0.2.0.');
if (git('status', '--porcelain', '--untracked-files=no'))
  stop('There are changes not committed. Commit or put them away first.');

const own = JSON.parse(readFileSync('package.json', 'utf8'));
const log = readFileSync('CHANGELOG.md', 'utf8');
const released = partOf(log, own.version) !== null;
const version = NUMBER.test(asked) ? asked : raised(own.version, asked);
// The number of package.json may be taken once, by its first release.
if (!higher(version, own.version) && !(version === own.version && !released))
  stop(`${version} is not higher than ${own.version}, the version there is now.`);
if (!partOf(log, 'Unreleased'))
  stop('CHANGELOG.md has nothing under "Unreleased", so there is nothing to release.');

const save = (path, json) => writeFileSync(path, `${JSON.stringify(json, null, 2)}\n`);
save('package.json', { ...own, version });
const lock = JSON.parse(readFileSync('package-lock.json', 'utf8'));
lock.version = version;
lock.packages[''].version = version;
save('package-lock.json', lock);
const day = new Date().toISOString().slice(0, 10);
writeFileSync('CHANGELOG.md', log.replace(/^## Unreleased$/m, `## Unreleased\n\n## ${version} (${day})`));
git('commit', '-qm', `chore: version ${version}`, 'package.json', 'package-lock.json', 'CHANGELOG.md');

console.log(
  `Version ${version} is ready in a commit. When it is on main and its checks pass, GitHub publishes it.`,
);
