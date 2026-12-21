import { defineConfig } from '@playwright/test';
import base from './playwright.config';

const server = base.webServer as Exclude<typeof base.webServer, undefined | unknown[]>;

/** `npm run shots`: pictures of the app for the documentation, made from invented data at real prices, so it
 * needs the internet. */
export default defineConfig({
  ...base,
  testMatch: /\.shots\.ts$/,
  workers: 1,
  webServer: { ...server, env: { ...server.env, FAKE_PRICES: '' } },
  projects: [{ name: 'shots', use: { viewport: { width: 1280, height: 800 } } }],
});
