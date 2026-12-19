import { defineConfig } from '@playwright/test';
import base from './playwright.config';

/** `npm run shots`: pictures of the app for the welcome page, made from invented data. */
export default defineConfig({
  ...base,
  testMatch: /\.shots\.ts$/,
  workers: 1,
  projects: [{ name: 'shots', use: { viewport: { width: 1280, height: 800 } } }],
});
