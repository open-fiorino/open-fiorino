import { type ChildProcess, spawn } from 'node:child_process';
import { expect } from '@playwright/test';
import pg from 'pg';

let next = 0;

/**
 * The app on its own empty database, for settings the shared server does not have. `prepare` fills the database before
 * the first start; with `started` false the app waits for `resume`. Call `stop` in `finally`.
 */
export async function ownServer(
  label: string,
  env: Record<string, string> = {},
  prepare?: (db: pg.Client) => Promise<void>,
  started = true,
) {
  const base = new URL(
    process.env['E2E_DATABASE_URL'] ?? 'postgres://openfiorino:openfiorino@127.0.0.1:5442/openfiorino_e2e',
  );
  const name = `${base.pathname.slice(1).replace(/_e2e$/, '')}_${label}_e2e`;
  const admin = async (query: string) => {
    const db = new pg.Client({ connectionString: new URL('/postgres', base).href });
    await db.connect();
    await db.query(query);
    await db.end();
  };
  const url = new URL(`/${name}`, base).href;
  await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin(`CREATE DATABASE ${name}`);
  if (prepare) {
    const db = new pg.Client({ connectionString: url });
    await db.connect();
    await prepare(db);
    await db.end();
  }
  // Apart from the other workers of the run, each of which may start servers too.
  const port =
    Number(process.env['E2E_PORT'] ?? 4410) +
    200 +
    20 * Number(process.env['TEST_PARALLEL_INDEX'] ?? 0) +
    next++;
  const lines: string[] = [];
  // The runner forces colours, and Node warns about a colour both forced and forbidden.
  const { FORCE_COLOR: _, ...inherited } = process.env;
  let settings: Record<string, string | undefined> = {
    ...inherited,
    PORT: String(port),
    DATABASE_URL: url,
    FAKE_PRICES: '1',
    PRICE_SOURCE: 'yahoo',
    SIGNUP: 'open',
    OPENFIORINO_SECRET_KEY: 'e2e-only-key-not-a-secret-0123456789',
    MAIL_ALLOW_INTERNAL: '127.0.0.1',
    MAIL_CHECK_MINUTES: '0',
    NO_COLOR: '1',
    ...env,
  };
  const start = () => {
    const app = spawn('node', ['apps/api/dist/main.js'], {
      env: settings,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    const heard = (chunk: Buffer) => lines.push(...chunk.toString().split('\n').filter(Boolean));
    app.stdout.on('data', heard);
    app.stderr.on('data', (chunk: Buffer) => {
      heard(chunk);
      process.stderr.write(chunk);
    });
    return app;
  };
  let app: ChildProcess | null = started ? start() : null;
  const baseURL = `http://127.0.0.1:${port}`;
  const ready = () =>
    expect
      .poll(
        () =>
          fetch(`${baseURL}/api/health`).then(
            (r) => r.ok,
            () => false,
          ),
        { timeout: 30_000 },
      )
      .toBe(true);
  if (app) await ready();
  const halt = async () => {
    if (!app || app.exitCode !== null || app.signalCode !== null) return;
    const running = app;
    const gone = new Promise((done) => running.once('exit', done));
    running.kill();
    // A shutdown held up by open connections on a busy machine must not stall the test.
    const late = setTimeout(() => running.kill('SIGKILL'), 10_000);
    await gone;
    clearTimeout(late);
  };
  const command = (args: string[], input?: Buffer) =>
    new Promise<{ code: number | null; out: Buffer; err: string }>((done) => {
      const run = spawn('node', ['apps/api/dist/cli/main.js', ...args], { env: settings });
      const out: Buffer[] = [];
      let err = '';
      run.stdout.on('data', (chunk: Buffer) => out.push(chunk));
      run.stderr.on('data', (chunk: Buffer) => (err += chunk.toString()));
      run.on('close', (code) => done({ code, out: Buffer.concat(out), err }));
      // A command that wants no input may be gone already.
      run.stdin.on('error', () => undefined);
      run.stdin.end(input ?? '');
    });
  return {
    baseURL,
    /** Starts the app again on the same data, as an update does. */
    restart: async () => {
      await halt();
      app = start();
      await ready();
    },
    /** The command of the administrator on the same data. */
    openfiorino: async (...args: string[]) => {
      const { code, out, err } = await command(args);
      return { code, out: out.toString(), err };
    },
    /** The same with a file on its input, and its output as it is. */
    command,
    /** Stops the app and leaves the data. */
    halt,
    /** Starts it again, also with some settings changed. */
    resume: async (changed: Record<string, string> = {}) => {
      settings = { ...settings, ...changed };
      app = start();
      await ready();
    },
    /** Tries to start the app with some settings changed, and says how it ended and what it wrote. */
    refused: (changed: Record<string, string> = {}) =>
      new Promise<{ code: number | null; said: string }>((done) => {
        const run = spawn('node', ['apps/api/dist/main.js'], { env: { ...settings, ...changed } });
        let said = '';
        run.stdout.on('data', (chunk: Buffer) => (said += chunk.toString()));
        run.stderr.on('data', (chunk: Buffer) => (said += chunk.toString()));
        // One that starts after all would run for ever.
        const late = setTimeout(() => run.kill(), 20_000);
        run.on('close', (code) => {
          clearTimeout(late);
          done({ code, said });
        });
      }),
    /** What the server has written to its log, errors too. */
    lines,
    sql: async <T = Record<string, unknown>>(query: string, params: unknown[] = []): Promise<T[]> => {
      const db = new pg.Client({ connectionString: url });
      await db.connect();
      try {
        return (await db.query(query, params)).rows as T[];
      } finally {
        await db.end();
      }
    },
    stop: async () => {
      app?.kill();
      await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    },
  };
}
