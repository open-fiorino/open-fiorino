// `node scripts/changelog.mjs 0.2.0`: prints the part of CHANGELOG.md about one version, for its release on GitHub.
// Addresses inside the repository become full ones, as a release has no files beside it.
import { readFileSync } from 'node:fs';

const REPOSITORY = 'open-fiorino/open-fiorino';

/** The part under `## 0.2.0`, without its heading; null when there is none or it is empty. */
export function partOf(text, version) {
  const parts = text.split(/^## /m).slice(1);
  const part = parts.find((p) => p.split(/\s/, 1)[0] === version);
  return part?.slice(part.indexOf('\n')).trim() || null;
}

export const withFullAddresses = (text, tag) =>
  text
    .replace(/(!\[[^\]]*\]\()(?!https?:)/g, `$1https://raw.githubusercontent.com/${REPOSITORY}/${tag}/`)
    .replace(/((?<!!)\[[^\]]*\]\()(?!https?:)/g, `$1https://github.com/${REPOSITORY}/blob/${tag}/`);

if (import.meta.main) {
  const version = process.argv[2] ?? '';
  const part = partOf(readFileSync('CHANGELOG.md', 'utf8'), version);
  if (!part) {
    console.error(`CHANGELOG.md has nothing under "## ${version}" (CONTRIBUTING.md, "Releasing a version").`);
    process.exit(1);
  }
  console.log(withFullAddresses(part, `v${version}`));
}
