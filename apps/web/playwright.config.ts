// Browser tests (docs/19 §1, docs/17 §10): the built workshop against a real engine started in
// temporary folders and fed with recorded flows; no agent is needed. The system Chrome runs
// headless, so no window opens and the user's own browser profile is never used.
import os from 'node:os';
import path from 'node:path';
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: 'e2e',
  testMatch: /.*\.spec\.ts$/,
  // The published package's run (`E2E_CLI`) leaves out the desktop app's tests: the app carries that package.
  testIgnore: process.env.E2E_CLI || process.platform !== 'win32' ? /masaustu\.spec\.ts$/ : [],
  outputDir: path.join(os.tmpdir(), 'e2e-results'),
  forbidOnly: true,
  fullyParallel: false,
  workers: 2,
  retries: 0,
  timeout: 90_000,
  expect: { timeout: 15_000 },
  reporter: [['list']],
  use: {
    channel: 'chrome',
    headless: true,
    viewport: { width: 1280, height: 800 },
    locale: 'tr-TR',
    timezoneId: 'Europe/Istanbul',
    colorScheme: 'light',
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
});
