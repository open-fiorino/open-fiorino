import { defineConfig } from '@playwright/test';
import { SERVER, watchBrowser } from './e2e/coverage';
import base from './playwright.config';

const server = base.webServer as Exclude<typeof base.webServer, undefined | unknown[]>;

// This file is read by every worker too, so each of them counts the pages it opens.
watchBrowser();
// Also for the servers that tests start themselves.
Object.assign(process.env, SERVER);

/** The browser tests as in `npm run e2e`, but with every line that ran written down: `npm run coverage:all`. */
export default defineConfig({
  ...base,
  webServer: {
    ...server,
    env: { ...server.env, ...SERVER },
    gracefulShutdown: { signal: 'SIGTERM', timeout: 5000 },
  },
});
