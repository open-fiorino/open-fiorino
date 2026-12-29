import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { type BrowserContext, chromium } from '@playwright/test';
import { shiftClock } from './day-shift.mjs';

/** The day the browser tests live on, unless `E2E_DAY` names another (docs/testing.md, "A fixed day"). */
export const FIXED_DAY = '2026-12-16';
const YEARS_AHEAD = 4;

/** `YYYY-MM-DD`, or `any`: a day from today to four years on. */
export function chosenDay(asked: string | undefined, now = Date.now()): string {
  if (!asked) return FIXED_DAY;
  if (asked === 'any') {
    const span = YEARS_AHEAD * 365 * 86_400_000;
    return new Date(now + Math.floor(Math.random() * span)).toISOString().slice(0, 10);
  }
  const noon = Date.parse(`${asked}T12:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(asked) || !noon || new Date(noon).toISOString().slice(0, 10) !== asked)
    throw new Error(`E2E_DAY must be a day as YYYY-MM-DD or "any", not "${asked}"`);
  return asked;
}

/** `options` of Node with `file` loaded first, once. */
export function withImport(options: string | undefined, file: string): string {
  const url = pathToFileURL(resolve(file)).href;
  return options?.includes(url) ? options : `${options ?? ''} --import ${url}`.trim();
}

/**
 * Puts the runner, the servers, the database queries and every browser window on one day, at noon UTC when the run
 * starts, so a test sees the same day wherever it runs. Read by every worker too; the first reading decides.
 */
export function fixDay(): void {
  if (!process.env['E2E_CLOCK_SHIFT']) {
    const day = chosenDay(process.env['E2E_DAY']);
    process.env['E2E_DAY'] = day;
    process.env['E2E_CLOCK_SHIFT'] = String(Date.parse(`${day}T12:00:00Z`) - Date.now());
    process.env['NODE_OPTIONS'] = withImport(process.env['NODE_OPTIONS'], 'e2e/clock.mjs');
    if (day !== FIXED_DAY) console.log(`The browser tests run on ${day}.`);
  }
  const shift = Number(process.env['E2E_CLOCK_SHIFT']);
  const launch = chromium.launch.bind(chromium);
  chromium.launch = async (options) => {
    const browser = await launch(options);
    const newContext = browser.newContext.bind(browser);
    browser.newContext = async (options) => {
      const context = await newContext(options);
      await context.addInitScript(shiftClock, shift);
      keepCookies(context);
      return context;
    };
    return browser;
  };
}

type Cookie = Parameters<BrowserContext['addCookies']>[0][number];

/**
 * The cookies with an end in `set-cookie` headers of a response to `url`, ending as they would at the real time `now`
 * (ms). Playwright counts the end on the moved clock and the browser keeps cookies on the real one.
 */
export function lastingCookies(
  headers: { name: string; value: string }[],
  url: string,
  now: number,
  shift: number,
) {
  const at = new URL(url);
  const folder = `/${at.pathname.slice(1).split('/').slice(0, -1).join('/')}`;
  return headers.flatMap(({ name, value }): Cookie[] => {
    if (name.toLowerCase() !== 'set-cookie') return [];
    const [pair = '', ...parts] = value.split(';');
    const sign = pair.indexOf('=');
    if (sign < 1) return [];
    const attrs = new Map(
      parts.map((p) => {
        const i = p.indexOf('=');
        return i < 0
          ? [p.trim().toLowerCase(), '']
          : [p.slice(0, i).trim().toLowerCase(), p.slice(i + 1).trim()];
      }),
    );
    const maxAge = attrs.get('max-age');
    const expires = attrs.get('expires');
    const end =
      maxAge !== undefined ? now + Number(maxAge) * 1000 : expires ? Date.parse(expires) - shift : Number.NaN;
    if (!(end > now)) return [];
    const path = attrs.get('path');
    const same = attrs.get('samesite')?.toLowerCase();
    return [
      {
        name: pair.slice(0, sign).trim(),
        value: pair.slice(sign + 1).trim(),
        domain: attrs.get('domain') || at.hostname,
        path: path?.startsWith('/') ? path : folder,
        expires: end / 1000,
        httpOnly: attrs.has('httponly'),
        secure: attrs.has('secure'),
        ...(same && { sameSite: same === 'none' ? 'None' : same === 'strict' ? 'Strict' : 'Lax' }),
      },
    ];
  });
}

/** Cookies set by answers to `context.request` (and `page.request`) end on the real clock, as in the browser. */
function keepCookies(context: BrowserContext) {
  const request = context.request;
  const fetch = request.fetch.bind(request);
  request.fetch = async (...args) => {
    const response = await fetch(...args);
    const real = ((Date as unknown as { real?: DateConstructor }).real ?? Date).now();
    const cookies = lastingCookies(response.headersArray(), response.url(), real, Date.now() - real);
    if (cookies.length) await context.addCookies(cookies);
    return response;
  };
}
