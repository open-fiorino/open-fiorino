// `node scripts/check-tag.mjs v0.2.0`: refuses a tag that is not the version of package.json, before an image is made.
import { readFileSync } from 'node:fs';

const { version } = JSON.parse(readFileSync('package.json', 'utf8'));
const tag = process.argv[2] ?? '';
if (tag !== `v${version}`) {
  console.error(`The tag "${tag}" should be "v${version}", the version of package.json (CONTRIBUTING.md).`);
  process.exit(1);
}
