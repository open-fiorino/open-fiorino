import { defineConfig } from '@playwright/test';
import { fixDay } from './e2e/fixed-day';

const port = Number(process.env['E2E_PORT'] ?? 4410);
const db =
  process.env['E2E_DATABASE_URL'] ?? 'postgres://openfiorino:openfiorino@127.0.0.1:5442/openfiorino_e2e';

fixDay();

/** Runs the built app on its own database with invented prices on a fixed day, so results never change. */
export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  workers: 4,
  reporter: 'list',
  // A busy machine passes the default 5 s; a check that fails waits longer, one that passes does not.
  expect: { timeout: 15_000, toPass: { timeout: 15_000 } },
  use: { baseURL: `http://127.0.0.1:${port}`, locale: 'pl-PL', trace: 'retain-on-failure' },
  projects: [
    { name: 'setup', testMatch: /\.setup\.ts$/ },
    { name: 'desktop', use: { viewport: { width: 1280, height: 900 } }, dependencies: ['setup'] },
    {
      name: 'phone',
      use: { viewport: { width: 390, height: 844 }, hasTouch: true },
      grep: /@phone/,
      dependencies: ['setup'],
    },
  ],
  webServer: {
    command: 'node e2e/server.mjs',
    url: `http://127.0.0.1:${port}/api/health`,
    env: {
      PORT: String(port),
      DATABASE_URL: db,
      FAKE_PRICES: '1',
      PRICE_SOURCE: 'yahoo',
      SIGNUP: 'open',
      // Hundreds of accounts from one address; the limits have tests of their own.
      NEW_ACCOUNTS_PER_HOUR: '100000',
      // Tests that guess passwords say another address, so they do not block the rest.
      TRUST_PROXY: '1',
      OPENFIORINO_SECRET_KEY: 'e2e-only-key-not-a-secret-0123456789',
      MAIL_ALLOW_INTERNAL: '127.0.0.1',
      MAIL_CHECK_MINUTES: '0',
      SALES_REGISTER: 'on',
    },
  },
});
