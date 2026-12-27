import type { INestApplicationContext } from '@nestjs/common';
import { describe, expect, it } from 'vitest';
import { read } from './args.js';
import { connection } from '../db/connection.js';
import { type Command, CliError, confirm, type Io, YES } from './command.js';
import { run } from './run.js';
import { table } from './table.js';

const done: string[] = [];
const list: Command = {
  name: 'accounts',
  summary: 'Lists them.',
  options: { json: { type: 'boolean' } },
  help: ['All of them.'],
  run: async (_, { options }, io) => io.out(options['json'] ? '[]' : 'none'),
};
const off: Command = {
  name: 'two-factor off',
  summary: 'Turns it off.',
  takes: ['e-mail'],
  options: YES,
  help: ['For one person.'],
  run: async (_, input, io) => {
    await confirm(io, input, `Turn off ${input.values['e-mail']}?`);
    done.push(input.values['e-mail']!);
  },
};
const broken: Command = {
  name: 'broken',
  summary: 'Fails.',
  options: { name: { type: 'string' } },
  help: [],
  run: async (_, { options }) => {
    throw options['name'] ? new Error(String(options['name'])) : 'plain';
  },
};
const alone: Command = {
  name: 'alone',
  summary: 'By itself.',
  help: [],
  alone: async (_, io) => io.out('ok'),
};
const restore: Command = {
  name: 'restore',
  summary: 'Puts one back.',
  mayTake: ['copy'],
  help: [],
  alone: async ({ values }, io) => io.out(values['copy'] ?? 'input'),
};
const ALL = [list, off, broken, alone, restore];

let [opened, closed] = [0, 0];
const start = async (argv: string[], ask: Io['ask'] = null) => {
  const [out, err]: [string[], string[]] = [[], []];
  const io: Io = { out: (t) => out.push(t), err: (t) => err.push(t), ask };
  const app = {
    close: async () => {
      closed++;
    },
  } as INestApplicationContext;
  const code = await run(ALL, argv, io, async () => (opened++, app));
  return { code, out: out.join('\n'), err: err.join('\n') };
};

describe('what was typed', () => {
  it('is a command with its values and options', () => {
    expect(read(ALL, ['two-factor', 'off', 'ola@example.com', '--yes'])).toMatchObject({
      command: { name: 'two-factor off' },
      input: { values: { 'e-mail': 'ola@example.com' }, options: { yes: true } },
    });
  });
  it('may take a value it does not need', async () => {
    expect(await start(['restore'])).toMatchObject({ code: 0, out: 'input' });
    expect(await start(['restore', 'a.dump'])).toMatchObject({ code: 0, out: 'a.dump' });
    const more = await start(['restore', 'a.dump', 'b.dump']);
    expect(more.code).toBe(2);
    expect(more.err).toMatch(/Too much was given: b\.dump[\s\S]*Usage: openfiorino restore \[<copy>\]/);
  });
  it.each([
    [['nope'], /no such command: nope[\s\S]*accounts {8}Lists them/],
    [['two-factor'], /no such command: two-factor/],
    [['two-factor', 'off'], /Give the e-mail\.[\s\S]*Usage: openfiorino two-factor off <e-mail> \[--yes\]/],
    [['accounts', 'more', 'words'], /Too much was given: more words/],
    [['accounts', '--jsn'], /--jsn[\s\S]*Usage: openfiorino accounts \[--json\]/],
  ])('%j is refused with what to type', async (argv, says) => {
    const answer = await start(argv);
    expect(answer).toMatchObject({ code: 2, out: '' });
    expect(answer.err).toMatch(says);
  });
  it('asks for help in every way, without starting the app', async () => {
    const before = opened;
    const all = [await start([]), await start(['help']), await start(['--help'])];
    for (const a of all) expect(a).toMatchObject({ code: 0, err: '' });
    expect(new Set(all.map((a) => a.out)).size).toBe(1);
    for (const c of ALL) {
      expect(all[0]!.out).toContain(c.summary);
      expect((await start([...c.name.split(' '), '--help'])).out).toContain(`Usage: openfiorino ${c.name}`);
    }
    expect((await start(['help', 'two-factor', 'off'])).out).toContain('For one person.');
    expect((await start(['broken', '-h'])).out).toContain('[--name <name>]');
    expect(opened).toBe(before);
  });
});

describe('running', () => {
  it('writes the result to one place, closes the app and ends with 0', async () => {
    const before = closed;
    expect(await start(['accounts'])).toEqual({ code: 0, out: 'none', err: '' });
    expect(await start(['accounts', '--json'])).toEqual({ code: 0, out: '[]', err: '' });
    expect(closed).toBe(before + 2);
  });
  it('starts no services for a command that needs none', async () => {
    const before = opened;
    expect(await start(['alone'])).toEqual({ code: 0, out: 'ok', err: '' });
    expect(opened).toBe(before);
  });
  it('takes nothing away without a yes', async () => {
    const at = ['two-factor', 'off', 'a@example.com'];
    expect(await start(at)).toMatchObject({ code: 2, err: expect.stringContaining('Add --yes') });
    expect(await start(at, async () => false)).toMatchObject({ code: 1, err: 'Nothing was changed.' });
    expect(done).toEqual([]);
    const asked: string[] = [];
    await start(at, async (q) => asked.push(q) > 0);
    await start([...at.slice(0, 2), 'b@example.com', '--yes']);
    expect(asked).toEqual(['Turn off a@example.com?']);
    expect(done).toEqual(['a@example.com', 'b@example.com']);
  });
  it('tells a failure in one sentence and ends with 1', async () => {
    expect(await start(['broken', '--name', 'No database'])).toEqual({
      code: 1,
      out: '',
      err: 'No database',
    });
    expect(await start(['broken'])).toEqual({ code: 1, out: '', err: 'plain' });
    expect(new CliError('x').code).toBe(1);
  });
});

describe('table', () => {
  it('lines up columns, and nothing typed by a person moves the cursor', () => {
    expect(
      table(
        ['ID', 'NAME'],
        [
          ['1', 'Ola'],
          ['22', 'J\u001b[31man‮'],
        ],
      ),
    ).toBe('ID  NAME\n1   Ola\n22  J?[31man?');
  });
});

describe('the database of a command', () => {
  it('goes to its programs in the environment, with the password decoded', () => {
    expect(connection('postgres://ola:p%40ss@db:5433/openfiorino?sslmode=require')).toEqual({
      PGHOST: 'db',
      PGPORT: '5433',
      PGUSER: 'ola',
      PGPASSWORD: 'p@ss',
      PGDATABASE: 'openfiorino',
      PGSSLMODE: 'require',
    });
    expect(connection('postgres://ola@db/openfiorino')).toEqual({
      PGHOST: 'db',
      PGUSER: 'ola',
      PGDATABASE: 'openfiorino',
    });
  });
});
