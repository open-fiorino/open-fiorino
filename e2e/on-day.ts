import { test as base } from '@playwright/test';
import { shiftClock } from './day-shift.mjs';
import { ADMIN, testServer } from './helpers';
import { ownServer } from './own-server';

type Server = Awaited<ReturnType<typeof ownServer>>;

const realNow = () => ((Date as unknown as { real?: DateConstructor }).real ?? Date).now();

/** Milliseconds from the real time to noon UTC of `day`, as `E2E_CLOCK_SHIFT` takes them. */
export const shiftTo = (day: string) => Date.parse(`${day}T12:00:00Z`) - realNow();

/**
 * Tests whose story is told on the dates of one day, such as the deadlines of a tax year. They live on `day` instead of
 * the day of the run: the tests, a server of their own (its address is `baseURL`) and every browser window. `from` is
 * the test to extend, e.g. that of `e2e/seeded.ts`.
 */
export function onDay(day: string, from = base) {
  const test = from.extend<object, { day: string; dayServer: Server }>({
    day: [day, { scope: 'worker', option: true }],
    dayServer: [
      async ({ day, browser }, use) => {
        const shift = shiftTo(day);
        shiftClock(shift);
        const newContext = browser.newContext.bind(browser);
        browser.newContext = async (options) => {
          const context = await newContext(options);
          await context.addInitScript(shiftClock, shift);
          return context;
        };
        // The settings of the shared server that its tests count on.
        const server = await ownServer(`day${day.replaceAll('-', '')}`, {
          NEW_ACCOUNTS_PER_HOUR: '100000',
          TRUST_PROXY: '1',
          SALES_REGISTER: 'on',
          E2E_CLOCK_SHIFT: String(shift),
        });
        // As on the shared server, whose first account is the administrator.
        const first = await fetch(`${server.baseURL}/api/auth/register`, {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify(ADMIN),
        });
        if (!first.ok) throw new Error(`The administrator was not made: ${first.status}`);
        const shared = { ...testServer };
        Object.assign(testServer, { url: server.baseURL, database: server.databaseUrl });
        await use(server);
        Object.assign(testServer, shared);
        await server.stop();
        browser.newContext = newContext;
        shiftClock(Number(process.env['E2E_CLOCK_SHIFT'] ?? 0));
      },
      { scope: 'worker', auto: true },
    ],
    baseURL: async ({ dayServer }, use) => use(dayServer.baseURL),
  });
  // A worker of its own for each day.
  test.use({ day });
  return test;
}
