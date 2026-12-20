/**
 * `npm run load:visit -- --people 10 --seconds 30`: that many people at once open screens one after another, without
 * a pause. A screen is all its requests at the same time, as after typing its address; `screens.json` has them.
 */
import { readFileSync } from 'node:fs';
import http from 'node:http';
import { parseArgs } from 'node:util';
import { STEP, templateOf } from './clone.mjs';
import { connect, database, serve } from './server.mjs';

const { values } = parseArgs({
  options: { people: { type: 'string', default: '10' }, seconds: { type: 'string', default: '30' } },
});
const day = new Date().toISOString().slice(0, 10);
const screens = Object.entries(
  JSON.parse(
    readFileSync(new URL('screens.json', import.meta.url), 'utf8')
      .replaceAll('{day}', day)
      .replaceAll('{month}', day.slice(0, 7))
      .replaceAll('{year}', day.slice(0, 4)),
  ),
);

const db = await connect(database());
const [{ homes }] = (await db.query(`SELECT count(*)::int - 3 AS homes FROM households`)).rows;
const owners = (await db.query(`SELECT id::int FROM users WHERE id < ${STEP} AND role = 'owner' ORDER BY id`))
  .rows;
await db.end();

const server = await serve(database());
const agent = new http.Agent({ keepAlive: true });
const ask = (path, person) =>
  new Promise((done) => {
    const headers = { cookie: `bilans_session=load-${person}` };
    http
      .get(`${server.base}/api/${path}`, { agent, headers }, (r) => {
        r.resume();
        r.on('end', () => done(r.statusCode === 200));
      })
      .on('error', () => done(false));
  });

/** News of badges come beside a screen that is already there, so they are measured apart. */
const NEWS = 'badges/news';
const news = [];
const times = [];
const byScreen = new Map();
let errors = 0;
const started = performance.now();
const end = started + Number(values.seconds) * 1000;
const any = (n) => Math.floor(Math.random() * n);

async function person() {
  while (performance.now() < end) {
    const home = 1 + any(homes);
    const id = owners[templateOf(home) - 1].id + home * STEP;
    for (let i = 0; i < 6 && performance.now() < end; i++) {
      const [screen, paths] = i ? screens[any(screens.length)] : screens[0];
      const from = performance.now();
      const count = (ok) => void (ok || errors++);
      const later = paths.includes(NEWS)
        ? ask(NEWS, id).then((ok) => (count(ok), news.push(performance.now() - from)))
        : null;
      await Promise.all(paths.filter((p) => p !== NEWS).map((p) => ask(p, id).then(count)));
      const ms = performance.now() - from;
      times.push(ms);
      byScreen.set(screen, [...(byScreen.get(screen) ?? []), ms]);
      await later;
    }
  }
}
await Promise.all(Array.from({ length: Number(values.people) }, person));
const took = (performance.now() - started) / 1000;
agent.destroy();
server.stop();

const at = (list, share) =>
  Math.round([...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * share))]);
console.log(
  `${homes} homes, ${values.people} people at once: ${times.length} screens, ${(times.length / took).toFixed(1)} a second, ` +
    `half under ${at(times, 0.5)} ms, 95% under ${at(times, 0.95)} ms, the slowest ${at(times, 1)} ms, ${errors} errors`,
);
if (news.length) console.log(`  news of badges: half under ${at(news, 0.5)} ms`);
const slow = [...byScreen].map(([s, t]) => [s, at(t, 0.5)]).sort((a, b) => b[1] - a[1]);
for (const [screen, ms] of slow.slice(0, 5)) console.log(`  ${screen}: ${ms} ms`);
if (errors) process.exitCode = 1;
