// `npm run image`: builds openfiorino:<version of package.json> with the version and the commit in its labels.
// A version means one commit for ever, so it refuses what would break that.
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

const git = (...args) => execFileSync('git', args, { encoding: 'utf8' }).trim();
const stop = (why) => {
  console.error(why);
  process.exit(1);
};

const LABEL = 'org.opencontainers.image';
const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const image = `openfiorino:${version}`;
if (git('status', '--porcelain'))
  stop('There are changes not committed. Commit them, so the image can be made again.');
const commit = git('rev-parse', 'HEAD');

const seen = spawnSync(
  'docker',
  ['image', 'inspect', '--format', `{{index .Config.Labels "${LABEL}.revision"}}`, image],
  { encoding: 'utf8' },
);
if (seen.error) stop('Docker was not found.');
const taken = seen.status === 0 ? seen.stdout.trim() || 'an unknown commit' : '';
if (taken === commit) {
  console.log(`${image} is already made from this commit.`);
  process.exit(0);
}
if (taken)
  stop(
    `${image} is already made from ${taken}. Raise "version" in package.json and commit it (CONTRIBUTING.md).`,
  );

const labels = {
  title: 'OpenFiorino',
  licenses: 'AGPL-3.0-only',
  source: 'https://github.com/open-fiorino/open-fiorino',
  version,
  revision: commit,
  created: git('show', '-s', '--format=%cI', 'HEAD'),
};
const built = spawnSync(
  'docker',
  [
    'build',
    '--tag',
    image,
    '--build-arg',
    `COMMIT=${commit}`,
    ...Object.entries(labels).flatMap(([k, v]) => ['--label', `${LABEL}.${k}=${v}`]),
    '.',
  ],
  { stdio: 'inherit' },
);
if (built.status !== 0) stop('The image was not built.');
console.log(`${image} is ready, from ${commit}.`);
