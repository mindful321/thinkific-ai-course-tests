import { defineConfig, devices } from '@playwright/test';
import { AUTH_STATE, env } from './config/env';

/**
 * Three lanes, each its own project, so a stubbed pass is never counted as a live pass:
 * - offline:    nothing from Thinkific. Unit tests of the oracles and harness self-tests. The default.
 * - stubbed-ai: the real app, except the AI generation response, which comes from a recorded fixture.
 * - live:       everything real.
 * A bare `npx playwright test` runs only the offline project (the others are `default: false`).
 */
const browserUse = {
  baseURL: env.baseUrl,
  storageState: AUTH_STATE,
  // page.route can't see requests a service worker handles, and the fault-injection fixture relies on it.
  serviceWorkers: 'block' as const,
};

export default defineConfig({
  globalSetup: './scripts/global-setup-auth.ts',
  fullyParallel: true,
  forbidOnly: env.isCI,
  workers: env.isCI ? 2 : undefined,
  // Retry infrastructure failures only. A failed assertion is never retried, so a real bug can't hide
  // behind a lucky second attempt. Verified in @playwright/test 1.66.1: retries accepts conditions.
  retries: [{ count: 2, condition: /Target crashed|worker process exited unexpectedly|net::ERR_|ECONNRESET|socket hang up/ }],
  reporter: env.isCI
    ? [['blob'], ['github'], ['list']]
    : [['html', { open: 'never' }], ['list']],
  use: {
    // Traces and video record cookies and typed values, and the CI report is public.
    trace: env.isCI ? 'off' : 'retain-on-failure',
    video: 'off',
    screenshot: 'only-on-failure',
    // Observed in discovery: the app's stable test ids are on data-qa.
    testIdAttribute: 'data-qa',
  },
  projects: [
    {
      name: 'offline',
      testDir: './tests/offline',
      metadata: { lane: 'offline' },
    },
    {
      name: 'stubbed-ai',
      testDir: './tests/stubbed',
      default: false,
      metadata: { lane: 'stubbed-ai' },
      use: { ...devices['Desktop Chrome'], ...browserUse },
    },
    {
      name: 'live',
      testDir: './tests/live',
      default: false,
      metadata: { lane: 'live' },
      use: { ...devices['Desktop Chrome'], ...browserUse },
    },
    // Other browsers run a small @cross-browser set: sign-in, create with AI, update, validation (two AI
    // generations per project). Phone sizes run @phone: sign-in, validation and create with AI. Editing a
    // course at phone size uses a different layout that these page objects don't cover yet (README, limits).
    {
      name: 'live-firefox',
      testDir: './tests/live',
      grep: /@cross-browser/,
      default: false,
      metadata: { lane: 'live' },
      use: { ...devices['Desktop Firefox'], ...browserUse },
    },
    {
      name: 'live-webkit',
      testDir: './tests/live',
      grep: /@cross-browser/,
      default: false,
      metadata: { lane: 'live' },
      use: { ...devices['Desktop Safari'], ...browserUse },
    },
    {
      name: 'live-phone-android',
      testDir: './tests/live',
      grep: /@phone/,
      default: false,
      metadata: { lane: 'live' },
      use: { ...devices['Pixel 7'], ...browserUse },
    },
    {
      name: 'live-phone-iphone',
      testDir: './tests/live',
      grep: /@phone/,
      default: false,
      metadata: { lane: 'live' },
      use: { ...devices['iPhone 15'], ...browserUse },
    },
  ],
});
