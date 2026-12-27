import type { INestApplicationContext } from '@nestjs/common';
import type { ParseArgsConfig } from 'node:util';

/** A failure to tell the administrator in one sentence, without a stack. */
export class CliError extends Error {
  constructor(
    message: string,
    /** 1: it did not work; 2: the command was typed wrong. */
    readonly code: 1 | 2 = 1,
  ) {
    super(message);
  }
}

/** Where a command writes and asks. Results go to `out`, everything else to `err`, so the output can be piped. */
export interface Io {
  out: (text: string) => void;
  err: (text: string) => void;
  /** Asks for a yes; null without a terminal. */
  ask: ((question: string) => Promise<boolean>) | null;
}

export interface Input {
  /** What stands after the name of the command, by the names in `takes`. */
  values: Record<string, string>;
  options: Record<string, string | boolean | undefined>;
}

export interface Command {
  /** One word or more: `accounts`, `two-factor off`. */
  name: string;
  summary: string;
  /** Names of required values, in their order. */
  takes?: string[];
  /** Names of values that may follow them. */
  mayTake?: string[];
  options?: NonNullable<ParseArgsConfig['options']>;
  /** Lines of `--help` under the usage. */
  help: string[];
  /** With the services of the app. */
  run?: (app: INestApplicationContext, input: Input, io: Io) => Promise<void>;
  /** Without them, on the database itself. */
  alone?: (input: Input, io: Io) => Promise<void>;
}

/** Before something is taken away: a yes at the terminal, or `--yes` in a script. */
export async function confirm(io: Io, { options }: Input, question: string): Promise<void> {
  if (options['yes'] === true) return;
  if (!io.ask)
    throw new CliError('There is no terminal to ask at. Add --yes to do it without a question.', 2);
  if (!(await io.ask(question))) throw new CliError('Nothing was changed.');
}
export const YES = { yes: { type: 'boolean' } } as const;
