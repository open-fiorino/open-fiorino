import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { type Browser, type BrowserContext, chromium, type Page } from '@playwright/test';
import { withImport } from './fixed-day';

const ROOT = resolve('coverage');
const BUILD = resolve('apps/web/dist/web/browser');
/** Environment of a server that writes down which of its code ran, once it is asked to stop. */
export const SERVER = {
  NODE_V8_COVERAGE: join(ROOT, 'server'),
  NODE_OPTIONS: withImport(process.env['NODE_OPTIONS'], 'scripts/coverage-server.mjs'),
};

interface Script {
  url: string;
  functions: { ranges: { startOffset: number; endOffset: number; count: number }[] }[];
}

/** For each file of the web app, a byte for every character: 1 when it ran in any page of this worker. */
const ran = new Map<string, Uint8Array>();

function note(scripts: Script[]) {
  for (const s of scripts) {
    const name = /\/([\w-]+\.js)$/.exec(new URL(s.url).pathname)?.[1];
    if (!name || !existsSync(join(BUILD, name))) continue;
    // The browser may no longer have the text of a script it left; the file has the same one.
    const now = new Uint8Array(ran.get(name)?.length ?? readFileSync(join(BUILD, name), 'utf8').length);
    // Outer code comes before what is inside it, so the inner count wins.
    for (const f of s.functions)
      for (const r of f.ranges) now.fill(r.count ? 1 : 0, r.startOffset, r.endOffset);
    const all = ran.get(name);
    if (!all) ran.set(name, now);
    else for (let i = 0; i < now.length; i++) if (now[i]) all[i] = 1;
  }
}

/** Counts the code of every page of every window, also of those that tests open on their own. */
export function watchBrowser() {
  const launch = chromium.launch.bind(chromium);
  chromium.launch = async (options) => watched(await launch(options));
  process.on('exit', () => {
    if (!ran.size) return;
    const dir = join(ROOT, 'browser', String(process.pid));
    mkdirSync(dir, { recursive: true });
    for (const [name, bytes] of ran) writeFileSync(join(dir, name), bytes);
  });
}

/** A page of the browser itself comes from a context too, so contexts are enough. */
function watched(browser: Browser): Browser {
  const newContext = browser.newContext.bind(browser);
  browser.newContext = async (options) => watchedContext(await newContext(options));
  return browser;
}

function watchedContext(context: BrowserContext): BrowserContext {
  const pages = new Set<Page>();
  const newPage = context.newPage.bind(context);
  context.newPage = async () => {
    const page = await newPage();
    pages.add(page);
    await start(page);
    return page;
  };
  const close = context.close.bind(context);
  context.close = async (options) => {
    for (const page of pages) await stop(page);
    await close(options);
  };
  return context;
}

const OPTIONS = { resetOnNavigation: false };

async function start(page: Page) {
  await page.coverage.startJSCoverage(OPTIONS);
  // A new document may throw away the code of the old one with its counts, so they are taken before.
  const [goto, reload] = [page.goto.bind(page), page.reload.bind(page)];
  page.goto = async (...args) => {
    await take(page);
    return goto(...args);
  };
  page.reload = async (...args) => {
    await take(page);
    return reload(...args);
  };
  const close = page.close.bind(page);
  page.close = async (options) => {
    await stop(page);
    await close(options);
  };
}

async function take(page: Page) {
  if (stopped.has(page) || page.url() === 'about:blank') return;
  note(await page.coverage.stopJSCoverage());
  await page.coverage.startJSCoverage(OPTIONS);
}

const stopped = new WeakSet<Page>();
async function stop(page: Page) {
  if (stopped.has(page) || page.isClosed()) return;
  stopped.add(page);
  // A page that crashed or hangs has nothing to say.
  await page.coverage.stopJSCoverage().then(note, () => undefined);
}
