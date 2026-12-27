import { parseArgs } from 'node:util';
import { CliError, type Command, type Input } from './command.js';

const usage = (c: Command) =>
  [
    'openfiorino',
    c.name,
    ...(c.takes ?? []).map((t) => `<${t}>`),
    ...(c.mayTake ?? []).map((t) => `[<${t}>]`),
    ...options(c),
  ].join(' ');
const options = (c: Command) =>
  Object.entries(c.options ?? {}).map(([name, o]) => `[--${name}${o.type === 'string' ? ` <${name}>` : ''}]`);

export function helpOf(c: Command): string {
  return [`Usage: ${usage(c)}`, '', ...c.help].join('\n');
}

export function helpOfAll(commands: Command[]): string {
  const width = Math.max(...commands.map((c) => c.name.length));
  return [
    'Usage: openfiorino <command>',
    '',
    ...commands.map((c) => `  ${c.name.padEnd(width)}  ${c.summary}`),
    '',
    'openfiorino <command> --help says more about one of them.',
  ].join('\n');
}

/** What was typed: help to print, or a command with its values. Anything unclear is an error that says what to type. */
export function read(
  commands: Command[],
  argv: string[],
): { help: string } | { command: Command; input: Input } {
  const words = argv.filter((a) => a !== '--help' && a !== '-h');
  const asked = words.length < argv.length;
  if (!words.length || words[0] === 'help') {
    const about = commands.find((c) => c.name === words.slice(1).join(' '));
    return { help: about ? helpOf(about) : helpOfAll(commands) };
  }
  const command = commands.find((c) => c.name.split(' ').every((w, i) => words[i] === w));
  if (!command)
    throw new CliError(`There is no such command: ${words.join(' ')}\n\n${helpOfAll(commands)}`, 2);
  if (asked) return { help: helpOf(command) };

  const wrong = (why: string) => new CliError(`${why}\n\n${helpOf(command)}`, 2);
  let parsed;
  try {
    parsed = parseArgs({
      args: words.slice(command.name.split(' ').length),
      options: command.options ?? {},
      allowPositionals: true,
    });
  } catch (e) {
    throw wrong((e as Error).message);
  }
  const takes = command.takes ?? [];
  const missing = takes[parsed.positionals.length];
  if (missing) throw wrong(`Give the ${missing}.`);
  const all = [...takes, ...(command.mayTake ?? [])];
  if (parsed.positionals.length > all.length)
    throw wrong(`Too much was given: ${parsed.positionals.slice(all.length).join(' ')}`);
  return {
    command,
    input: {
      values: Object.fromEntries(parsed.positionals.map((p, i) => [all[i]!, p])),
      options: parsed.values as Input['options'],
    },
  };
}
