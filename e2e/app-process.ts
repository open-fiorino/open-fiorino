import { type ChildProcess, spawn } from 'node:child_process';
import { createServer } from 'node:net';

/**
 * A port nobody listens on, chosen by the system. It lies outside the ports counted from `E2E_PORT`, so runs at the
 * same time never meet on it.
 */
export function freePort(): Promise<number> {
  return new Promise((done, fail) => {
    const probe = createServer();
    probe.once('error', fail);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as { port: number };
      probe.close(() => done(port));
    });
  });
}

/** The built app with `env`. `out` gets each line it writes, errors too; errors are also shown. */
export function launch(env: NodeJS.ProcessEnv, out?: (line: string) => void) {
  const said: string[] = [];
  const app = spawn('node', ['apps/api/dist/main.js'], { env, stdio: ['ignore', 'pipe', 'pipe'] });
  const heard = (chunk: Buffer) => {
    for (const line of chunk.toString().split('\n').filter(Boolean)) {
      said.push(line);
      out?.(line);
    }
  };
  app.stdout.on('data', heard);
  app.stderr.on('data', (chunk: Buffer) => {
    process.stderr.write(chunk);
    heard(chunk);
  });
  return { app, said };
}

/**
 * Waits until the app says it listens and answers its health check. Fails at once with what it wrote when it ends
 * first, so a server of another run on the same port can never stand in for it.
 */
export async function ready(
  { app, said }: { app: ChildProcess; said: string[] },
  port: number,
  timeout = 30_000,
) {
  const tail = () => said.slice(-30).join('\n');
  const mark = new RegExp(`http://localhost:${port}(?!\\d)`);
  const listens = () => said.some((line) => mark.test(line));
  const until = Date.now() + timeout;
  for (;;) {
    if (app.exitCode !== null || app.signalCode !== null) {
      throw new Error(
        `The app ended before it was ready (${app.signalCode ?? `code ${app.exitCode}`}):\n${tail()}`,
      );
    }
    if (
      listens() &&
      (await fetch(`http://127.0.0.1:${port}/api/health`).then(
        (r) => r.ok,
        () => false,
      ))
    )
      return;
    if (Date.now() > until) throw new Error(`The app was not ready in ${timeout} ms:\n${tail()}`);
    await new Promise((r) => setTimeout(r, 100));
  }
}
