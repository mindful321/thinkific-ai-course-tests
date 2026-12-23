import { chromium } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';
import { AUTH_STATE, env, hasLiveCredentials, missingLiveVars } from '../config/env';
import { isBlockedHost } from '../config/network';

/**
 * Logs in once per run and saves the session to playwright/.auth/state.json.
 *
 * This runs outside any test on purpose: a password typed inside a test shows up in step titles
 * and traces, which end up in the HTML report. Code in globalSetup never reaches the report.
 *
 * Without credentials it does nothing, so a fresh clone runs the offline lane with no account.
 * Every label and URL here was observed in discovery (docs/DISCOVERY.md, "Account and session").
 */
export default async function globalSetup(): Promise<void> {
  if (env.skipAuth) return;
  if (!hasLiveCredentials()) {
    console.log(`[auth] Skipped: ${missingLiveVars().join(', ')} not set. Only the offline lane can run.`);
    return;
  }
  fs.mkdirSync(path.dirname(AUTH_STATE), { recursive: true });

  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ baseURL: env.baseUrl, serviceWorkers: 'block' });
    await context.route(isBlockedHost, (route) => route.abort());
    const page = await context.newPage();
    const response = await page.goto('/users/sign_in');
    const emailField = page.getByLabel('Email (required)');
    const formShown = await emailField.waitFor({ timeout: 30_000 }).then(() => true, () => false);
    if (!formShown) {
      // Seen on GitHub-hosted runners: the sign-in form never appears. Report what was served instead
      // (status, title, heading; never cookies or body) and stop. No attempt is made to get past it.
      const title = await page.title().catch(() => '');
      const heading = await page.locator('h1, h2').first().innerText({ timeout: 2_000 }).catch(() => '');
      throw new Error(
        `blocked: sign-in form not shown (HTTP ${response?.status() ?? '?'}, title "${title}", heading "${heading.slice(0, 80)}", path ${new URL(page.url()).pathname}). Likely a bot or browser check on this network.`,
      );
    }
    await emailField.fill(env.email!);
    await page.getByLabel('Password (required)').fill(env.password!);
    await page.getByRole('button', { name: 'Sign in' }).click();

    // Signed in: the app lands on /manage. Anything else is reported, never worked around.
    const outcome = await Promise.race([
      page.waitForURL(/\/manage(\/|$|\?)/, { timeout: 30_000 }).then(() => 'ok' as const),
      page.getByText('Invalid email or password.').waitFor({ timeout: 30_000 }).then(() => 'rejected' as const),
    ]).catch(() => 'unknown' as const);

    if (outcome === 'rejected') {
      // Also what the page says when reCAPTCHA can't load (seen in discovery with Google blocked).
      throw new Error('blocked: sign-in rejected ("Invalid email or password."). Check credentials, or whether reCAPTCHA could load.');
    }
    if (outcome !== 'ok') {
      throw new Error(`blocked: auth challenge or unexpected page after sign-in (${new URL(page.url()).pathname}). Not attempting to pass it.`);
    }
    await context.storageState({ path: AUTH_STATE });
    console.log('[auth] Signed in; session saved.');
  } finally {
    await browser.close();
  }
}
