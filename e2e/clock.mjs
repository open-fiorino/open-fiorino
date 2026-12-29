/**
 * Loaded by Node into every program of the browser tests (`NODE_OPTIONS`, see `e2e/fixed-day.ts`): the server, the
 * tests and the commands they start live on the day of the run, and so does every query they send to the database.
 */
import { createRequire } from 'node:module';
import { shiftClock, shiftSql } from './day-shift.mjs';

const shift = Number(process.env.E2E_CLOCK_SHIFT);
if (process.env.E2E_CLOCK_SHIFT && Number.isFinite(shift)) {
  shiftClock(shift);
  const { Client } = createRequire(import.meta.url)('pg');
  const query = Client.prototype.query;
  Client.prototype.query = function (config, ...rest) {
    // The shift of the moment: tests of one day move the clock again (`e2e/on-day.ts`).
    const now = Date.now() - Date.real.now();
    if (typeof config === 'string') return query.call(this, shiftSql(config, now), ...rest);
    if (config && typeof config.text === 'string') config.text = shiftSql(config.text, now);
    return query.call(this, config, ...rest);
  };
}
