import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium } from '@playwright/test';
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
      return context;
    };
    return browser;
  };
}
