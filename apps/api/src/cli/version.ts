import { project } from '../common/project.js';
import type { Command } from './command.js';

export const version: Command = {
  name: 'version',
  summary: 'Prints the version of the app and the commit it was built from.',
  help: ['The commit is known only in an image made by `npm run image`.'],
  alone: async (_, io) => {
    io.out(`${project.version} (commit ${process.env['OPENFIORINO_COMMIT'] || 'unknown'})`);
  },
};
