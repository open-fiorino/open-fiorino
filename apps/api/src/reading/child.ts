import { fork } from 'node:child_process';
import { readFile, writeFile } from 'node:fs/promises';

const MB = 1024 * 1024;

export interface Limits {
  ms: number;
  /** Of the whole process. */
  memoryBytes: number;
  /** Of its objects; less than the whole makes it clean up in time instead of growing. */
  heapBytes?: number;
}

/** Enough for the largest file let in, read on a slow machine. */
export const LIMITS: Limits = { ms: 15_000, memoryBytes: 512 * MB, heapBytes: 256 * MB };

export type Outcome<T> =
  | { kind: 'done'; value: T }
  | { kind: 'too-slow' }
  | { kind: 'too-big' }
  /** The process ended without an answer. */
  | { kind: 'failed' };

/** Files read at one time; the next ones wait, so many uploads at once do not take the memory of the machine. */
const AT_ONCE = 2;
const POLL_MS = 20;
let running = 0;
const waiting: (() => void)[] = [];

async function turn(): Promise<() => void> {
  if (running >= AT_ONCE) await new Promise<void>((go) => waiting.push(go));
  else running++;
  // The place goes straight to the next one waiting.
  return () => {
    const next = waiting.shift();
    if (next) next();
    else running--;
  };
}

async function rss(pid: number): Promise<number> {
  const status = await readFile(`/proc/${pid}/status`, 'utf8').catch(() => '');
  const kb = /^VmRSS:\s+(\d+)/m.exec(status);
  return kb ? Number(kb[1]) * 1024 : 0;
}

/**
 * Answers `job` in a child process made for it and killed past the time or memory limit, so a file from outside can
 * neither stop the server nor take it down. `worker` gets the job as a message and sends one message back.
 */
export async function inChild<T>(worker: URL, job: unknown, limits = LIMITS): Promise<Outcome<T>> {
  const done = await turn();
  try {
    return await run<T>(worker, job, limits);
  } finally {
    done();
  }
}

function run<T>(worker: URL, job: unknown, limits: Limits): Promise<Outcome<T>> {
  return new Promise((resolve) => {
    const child = fork(worker, {
      serialization: 'advanced',
      stdio: ['ignore', 'ignore', 'ignore', 'ipc'],
      execArgv: [`--max-old-space-size=${Math.ceil((limits.heapBytes ?? limits.memoryBytes) / MB)}`],
      // Nothing of the server's settings, such as the key of the vault, is there to be read.
      env: {},
    });
    // When the machine or the container runs out of memory, the system ends the reader and never the server.
    void writeFile(`/proc/${child.pid}/oom_score_adj`, '1000').catch(() => undefined);
    let result: Outcome<T> | null = null;
    const stop = (r: Outcome<T>) => {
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
    child.once('message', (value: T) => (result ??= { kind: 'done', value }));
    child.once('error', () => stop({ kind: 'failed' }));
    child.once('close', (_code, signal) => {
      // A full heap, or the system short of memory.
      if (signal === 'SIGABRT' || signal === 'SIGKILL') result ??= { kind: 'too-big' };
      clearTimeout(timer);
      clearInterval(poll);
      resolve(result ?? { kind: 'failed' });
    });
    child.send(job as object, (e) => e && stop({ kind: 'failed' }));
  });
}
