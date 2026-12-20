/** Databases and the server of load tests. Their names end with `_load`, so no other database can be written over. */
import { spawn } from 'node:child_process';
import pg from 'pg';

const BASE = process.env.LOAD_DATABASE_URL ?? 'postgres://bilans:bilans@127.0.0.1:5442/bilans_load';

export function database(suffix = '') {
  const url = new URL(BASE);
  if (!/^\/\w+_load$/.test(url.pathname)) throw new Error('The name of the database must end with _load');
  url.pathname = url.pathname.replace(/_load$/, `${suffix}_load`);
  return url;
}

export async function connect(url) {
  const db = new pg.Client({ connectionString: url.href });
  await db.connect();
  return db;
}

/** An empty database, or a copy of `from`; the one that was there is gone. */
export async function create(url, from) {
  const name = url.pathname.slice(1);
  const admin = await connect(new URL('/postgres', url));
  await admin.query(`DROP DATABASE IF EXISTS ${name} WITH (FORCE)`);
  await admin.query(`CREATE DATABASE ${name}${from ? ` TEMPLATE ${from.pathname.slice(1)}` : ''}`);
  await admin.end();
}

/** The built app on `url` with invented prices. Call `stop` when done. */
export async function serve(url) {
  const port = Number(process.env.LOAD_PORT ?? 4480);
  const app = spawn('node', ['apps/api/dist/main.js'], {
    env: {
      ...process.env,
      PORT: String(port),
      DATABASE_URL: url.href,
      FAKE_PRICES: '1',
      CHAT_PROVIDER: 'fake',
      SIGNUP: 'open',
      NEW_ACCOUNTS_PER_HOUR: '100000',
      BILANS_SECRET_KEY: 'load-only-key-not-a-secret-0123456789',
      MAIL_CHECK_MINUTES: '0',
    },
    stdio: ['ignore', 'ignore', 'inherit'],
  });
  const base = `http://127.0.0.1:${port}`;
  const up = () =>
    fetch(`${base}/api/health`).then(
      (r) => r.ok,
      () => false,
    );
  // The first start on a large database also makes the indexes of new migrations.
  for (let tries = 0; !(await up()); tries++) {
    if (app.exitCode !== null || tries > 1200) throw new Error('The server did not start. Is the app built?');
    await new Promise((ok) => setTimeout(ok, 500));
  }
  return { base, stop: () => app.kill() };
}
