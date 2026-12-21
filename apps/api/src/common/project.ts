import { readFileSync } from 'node:fs';

export interface Project {
  version: string;
  /** The site of the project; null until `homepage` in the root `package.json` has it. */
  homepage: string | null;
}

export function projectOf(text: string): Project {
  const { version, homepage } = JSON.parse(text) as { version: string; homepage?: string };
  return {
    version,
    homepage: homepage && homepage.startsWith('https://') && URL.canParse(homepage) ? homepage : null,
  };
}

/** From the root `package.json`, which the image has too: the one place for the version and the address. */
export const project = projectOf(readFileSync(new URL('../../../../package.json', import.meta.url), 'utf8'));
