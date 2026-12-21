import type { INestApplicationContext } from '@nestjs/common';
import { read } from './args.js';
import { CliError, type Command, type Io } from './command.js';

/** Runs what was typed and gives the code to end with. `open` starts the services of the app, only when needed. */
export async function run(
  commands: Command[],
  argv: string[],
  io: Io,
  open: () => Promise<INestApplicationContext>,
): Promise<number> {
  try {
    const asked = read(commands, argv);
    if ('help' in asked) {
      io.out(asked.help);
      return 0;
    }
    const { command, input } = asked;
    if (command.alone) {
      await command.alone(input, io);
      return 0;
    }
    const app = await open();
    try {
      await command.run?.(app, input, io);
      return 0;
    } finally {
      await app.close();
    }
  } catch (e) {
    if (e instanceof CliError) {
      io.err(e.message);
      return e.code;
    }
    io.err(e instanceof Error ? e.message || e.name : String(e));
    return 1;
  }
}
