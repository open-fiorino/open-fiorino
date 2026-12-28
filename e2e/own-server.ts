import { spawn } from 'node:child_process';
import pg from 'pg';
import { freePort, launch, ready } from './app-process';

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
  // One per worker: a test repeated in two workers at once must not drop the database of the other.
  const worker = process.env['TEST_WORKER_INDEX'] ?? '0';
  const name = `${base.pathname.slice(1).replace(/_e2e$/, '')}_${label}_w${worker}_e2e`;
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
  const port = await freePort();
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
  const start = () => launch(settings, (line) => lines.push(line));
  let run = started ? start() : null;
  const baseURL = `http://127.0.0.1:${port}`;
  if (run) {
    try {
      await ready(run, port);
    } catch (e) {
      run.app.kill();
      await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
      throw e;
    }
  }
  const halt = async (signal: NodeJS.Signals = 'SIGTERM') => {
    if (!run) return;
    const { app } = run;
    if (app.exitCode !== null || app.signalCode !== null) return;
    const gone = new Promise((done) => app.once('exit', done));
    app.kill(signal);
    // A shutdown held up by open connections on a busy machine must not stall the test.
    const late = setTimeout(() => app.kill('SIGKILL'), 10_000);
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
    databaseUrl: url,
    /** Starts the app again on the same data, as an update does. */
    restart: async () => {
      await halt();
      run = start();
      await ready(run, port);
    },
    /** The command of the administrator on the same data. */
    openfiorino: async (...args: string[]) => {
      const { code, out, err } = await command(args);
      return { code, out: out.toString(), err };
    },
    /** The same with a file on its input, and its output as it is. */
    command,
    /** The path of a one-time link for `email`; fails with what the command wrote when it gives none. */
    linkOf: async (email: string) => {
      const { code, out, err } = await command(['link', email]);
      if (code !== 0) throw new Error(`openfiorino link ended with code ${code}:\n${err}`);
      return new URL(out.toString().trim()).pathname;
    },
    /** Stops the app and leaves the data; `SIGKILL` as a crash. */
    halt,
    /** A second app on the same data and another port. Kill it when done. */
    another: async () => {
      const other = await freePort();
      const second = launch({ ...settings, PORT: String(other) });
      try {
        await ready(second, other);
      } catch (e) {
        second.app.kill();
        throw e;
      }
      return second.app;
    },
    /** Starts it again, also with some settings changed. */
    resume: async (changed: Record<string, string> = {}) => {
      settings = { ...settings, ...changed };
      run = start();
      await ready(run, port);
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
      run?.app.kill();
      await admin(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
    },
  };
}
