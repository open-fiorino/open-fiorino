import { readFile } from 'node:fs/promises';
import type { Command } from './command.js';

export const version: Command = {
  name: 'version',
  summary: 'Prints the version of the app and the commit it was built from.',
  help: ['The commit is known only in an image made by `npm run image`.'],
  alone: async (_, io) => {
    const file = await readFile(new URL('../../../../package.json', import.meta.url), 'utf8');
    const { version } = JSON.parse(file) as { version: string };
    io.out(`${version} (commit ${process.env['BILANS_COMMIT'] || 'unknown'})`);
  },
};
