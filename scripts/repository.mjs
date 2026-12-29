// Where the project is on GitHub, from package.json: the one place in the code with its address.
import { readFileSync } from 'node:fs';

const { repository } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
/** `owner/name`. */
export const REPOSITORY = repository.replace(/^github:/, '');
export const HOME = `https://github.com/${REPOSITORY}`;
/** The published image, without a version. The workflow of a release builds the same name from the owner. */
export const IMAGE = `ghcr.io/${REPOSITORY.split('/')[0].toLowerCase()}/openfiorino`;
