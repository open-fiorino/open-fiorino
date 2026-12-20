import { readdirSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { describe, expect, it } from 'vitest';
import { bombPdf, slowPdf, writePdf } from '../testing/pdf.js';
import { readPdf } from './pdf.js';

const MB = 1024 * 1024;

function children(): number[] {
  return readdirSync('/proc')
    .filter((d) => /^\d+$/.test(d))
    .filter((d) => {
      try {
        const stat = readFileSync(`/proc/${d}/stat`, 'utf8');
        return Number(stat.slice(stat.lastIndexOf(')') + 2).split(' ')[1]) === process.pid;
      } catch {
        return false;
      }
    })
    .map(Number);
}

describe('readPdf', () => {
  it('reads text without a password', async () => {
    const r = await readPdf(writePdf(['Hello']), []);
    expect(r).toEqual({ kind: 'text', text: 'Hello' });
  });

  it('opens with the password that fits and waits when none does', async () => {
    const locked = writePdf(['Tajne'], 'pesel-1');
    expect(await readPdf(locked, [])).toEqual({ kind: 'locked', tried: 0 });
    expect(await readPdf(locked, ['zle'])).toEqual({ kind: 'locked', tried: 1 });
    expect(await readPdf(locked, ['zle', 'pesel-1'])).toEqual({ kind: 'text', text: 'Tajne' });
  });

  it('calls a broken file unreadable', async () => {
    expect(await readPdf(new TextEncoder().encode('not a pdf'), ['x'])).toEqual({ kind: 'unreadable' });
  });

  it('refuses a small file that unpacks to a gigabyte and ends its process', async () => {
    const bomb = bombPdf(1024 * MB);
    expect(bomb.length).toBeLessThan(2 * MB);
    const before = children();
    expect(await readPdf(bomb, [])).toEqual({ kind: 'too-big' });
    expect(children()).toEqual(before);
  });

  it('refuses a file that reads too long while the server keeps answering', async () => {
    const server = createServer((_req, res) => res.end('ok'));
    await new Promise<void>((done) => server.listen(0, '127.0.0.1', done));
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
    try {
      const started = Date.now();
      const reading = readPdf(slowPdf(5), [], { ms: 1000, memoryBytes: 2048 * MB });
      await new Promise((r) => setTimeout(r, 300));
      const asked = Date.now();
      expect(await (await fetch(url)).text()).toBe('ok');
      expect(Date.now() - asked).toBeLessThan(200);
      expect(await reading).toEqual({ kind: 'too-slow' });
      expect(Date.now() - started).toBeLessThan(3000);
    } finally {
      server.close();
    }
  });
});
