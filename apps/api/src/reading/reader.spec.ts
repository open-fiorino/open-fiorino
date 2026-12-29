import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { BadRequestException } from '@nestjs/common';
import { strToU8 } from 'fflate';
import { describe, expect, it } from 'vitest';
import { INTEGRATIONS } from '@openfiorino/integrations';
import { inLanguage } from '../i18n/texts.js';
import { answer } from './files.js';
import { MAX_ROWS } from './file-limits.js';
import { readSent } from './reader.js';

const worker = new URL('../testing/child-worker.ts', import.meta.url);
const read = (name: string, limits = { ms: 5000, memoryBytes: 200 * 1024 * 1024 }) =>
  readSent('recognise', { name, data: strToU8('x') }, undefined, { worker, limits }) as unknown as Promise<{
    started: number;
    ended: number;
  }>;

describe('readSent', () => {
  it('stops a reader that never ends and answers 400', async () => {
    const started = Date.now();
    const refused = read('endless', { ms: 500, memoryBytes: 200 * 1024 * 1024 });
    await expect(refused).rejects.toThrow('Odczyt tego pliku trwa za długo');
    await expect(refused).rejects.toBeInstanceOf(BadRequestException);
    expect(Date.now() - started).toBeLessThan(3000);
  });

  it('stops a reader that takes the memory while the server keeps answering', async () => {
    const server = createServer((_req, res) => res.end('ok'));
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    try {
      const refused = read('greedy');
      await expect(refused).rejects.toThrow('zajmuje za dużo pamięci');
      const answered = await fetch(`http://127.0.0.1:${(server.address() as AddressInfo).port}/`);
      expect(await answered.text()).toBe('ok');
    } finally {
      server.close();
    }
  });

  it('answers 400 when the reader dies', async () => {
    await expect(read('crash')).rejects.toThrow('Nie udało się odczytać');
  });

  it('reads in the language of the request', async () => {
    expect(await inLanguage('en', () => read('language'))).toEqual({ language: 'en' });
  });

  it('reads two files at a time; the third one waits and is then read', async () => {
    const files = await Promise.all([read('a'), read('b'), read('c')]);
    const [, , third] = files.toSorted((x, y) => x.started - y.started);
    const ended = files.filter((f) => f !== third).map((f) => f.ended);
    expect(third!.started).toBeGreaterThanOrEqual(Math.min(...ended));
  });
});

describe('answer', () => {
  const csv = (text: string) => ({ name: 'plik.csv', data: strToU8(text) });

  it('gives what is wrong with a file as an answer', () => {
    expect(answer({ task: 'bank', file: csv('x;1\n'.repeat(MAX_ROWS + 1)) })).toMatchObject({
      error: { code: 'common.fileTooLarge' },
    });
    expect(answer({ task: 'bank', file: csv('') })).toHaveProperty('error.message');
    expect(answer({ task: 'broker', file: csv('a;b'), options: { adapter: 'xtb' } })).toHaveProperty(
      'error.message',
    );
  });

  it('answers in the language of the request', () => {
    const steps = INTEGRATIONS.find((i) => i.id === 'bossa')!.texts.en.kinds.financial!.steps.join(' ');
    const job = { task: 'broker', options: { adapter: 'bossa:financial' }, language: 'en' } as const;
    expect(answer({ ...job, file: csv('data;tytuł operacji;szczegóły;kwota\n;;;\n') })).toEqual({
      error: { message: 'The file “Financial history” has the right layout but contains no transactions.' },
    });
    expect(answer({ ...job, file: csv('a;b;c\n1;2;3\n') })).toEqual({
      error: {
        message: `This doesn't look like “Bossa (DM BOŚ): Financial history”. How to download the right file: ${steps}`,
      },
    });
    expect(answer({ task: 'broker', file: csv('Dzień;Ile\n1;2\n'), language: 'en' })).toMatchObject({
      read: { message: "I don't recognise the layout of this file. Point to the columns yourself." },
    });
  });

  it('asks about a layout nobody knows', () => {
    expect(answer({ task: 'bank', file: csv('Dzień;Ile\n1;2\n') })).toEqual({
      read: {
        grid: [
          ['Dzień', 'Ile'],
          ['1', '2'],
        ],
      },
    });
    expect(answer({ task: 'broker', file: csv('Dzień;Ile\n1;2\n') })).toMatchObject({
      read: { needs: 'mapping', candidates: [] },
    });
  });
});
