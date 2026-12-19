import { fork } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { LIMITS } from './engine.js';

export type PdfText =
  | { kind: 'text'; text: string }
  | { kind: 'locked'; tried: number }
  | { kind: 'unreadable' }
  | { kind: 'too-big' }
  | { kind: 'too-slow' };

export interface PdfJob {
  data: Uint8Array;
  passwords: string[];
}

export interface PdfLimits {
  ms: number;
  memoryBytes: number;
}

const DEFAULT: PdfLimits = { ms: LIMITS.pdfReadMs, memoryBytes: LIMITS.pdfMemoryBytes };
const POLL_MS = 20;
const WORKER = new URL(
  import.meta.url.endsWith('.ts') ? './pdf-worker.ts' : './pdf-worker.js',
  import.meta.url,
);

async function rss(pid: number): Promise<number> {
  const status = await readFile(`/proc/${pid}/status`, 'utf8').catch(() => '');
  const kb = /^VmRSS:\s+(\d+)/m.exec(status);
  return kb ? Number(kb[1]) * 1024 : 0;
}

/**
 * Text of a PDF, opened with the first password that fits; `locked` when none does. pdf.js runs in a child
 * process that is killed past the time or memory limit, so a crafted file cannot take the server down.
 */
export function readPdf(data: Uint8Array, passwords: string[], limits = DEFAULT): Promise<PdfText> {
  return new Promise((resolve) => {
    const child = fork(WORKER, {
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      execArgv: [`--max-old-space-size=${Math.ceil(limits.memoryBytes / 1024 / 1024)}`],
    });
    let result: PdfText | null = null;
    const stop = (r: PdfText) => {
      result ??= r;
      child.kill('SIGKILL');
    };
    const timer = setTimeout(() => stop({ kind: 'too-slow' }), limits.ms);
    const poll = setInterval(() => {
      if (child.pid === undefined) return;
      void rss(child.pid).then((bytes) => {
        if (bytes > limits.memoryBytes) stop({ kind: 'too-big' });
      });
    }, POLL_MS);
    const finish = () => {
      clearTimeout(timer);
      clearInterval(poll);
      resolve(result ?? { kind: 'unreadable' });
    };
    child.once('message', (r: PdfText) => (result ??= r));
    child.once('error', () => stop({ kind: 'unreadable' }));
    child.once('close', finish);
    child.send({ data, passwords } satisfies PdfJob, (e) => e && stop({ kind: 'unreadable' }));
  });
}
