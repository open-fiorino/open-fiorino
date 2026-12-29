// `node scripts/compose-image.mjs`: compose.yml for people who install from the published image. It is ours with the
// image instead of the build, so there is one file to keep. Each release has it (.github/workflows/release.yml).
import { readFileSync } from 'node:fs';

const IMAGE = 'ghcr.io/open-fiorino/openfiorino';
const ours = readFileSync('compose.yml', 'utf8');
const built = '    build: .\n    image: openfiorino:latest\n';
if (ours.split(built).length !== 2) {
  console.error('compose.yml no longer has the build and the image of the app side by side.');
  process.exit(1);
}
console.log(
  ours
    .replace(
      /^#.*\n/,
      '# OpenFiorino from its image. How to install and update: https://github.com/open-fiorino/open-fiorino\n',
    )
    .replace(
      built,
      `    # The newest version, or the one chosen in .env: OPENFIORINO_VERSION=0.1.0\n    image: ${IMAGE}:\${OPENFIORINO_VERSION:-latest}\n`,
    )
    .trimEnd(),
);
