import { test as base, devices, Page, TestInfo } from '@playwright/test';
import { AUTH_STATE } from '../../config/env';
import { isBlockedHost } from '../../config/network';
import { courseName } from './naming';
import { NetworkWatch } from './network-watch';

export { courseName } from './naming';

/**
 * Runs `body` as a named oracle step. The kill-matrix classifier only counts a fault as caught
 * when the failing step's title is the one the fault declared, so every assertion that a fault
 * targets must sit inside one of these. Names are stable ids, e.g. 'persisted-after-reload'.
 */
export function oracle<T>(name: string, body: () => Promise<T>): Promise<T> {
  if (!/^[a-z0-9-]+$/.test(name)) throw new Error(`Oracle name "${name}" must be kebab-case.`);
  return base.step(`ORACLE:${name}`, body);
}

type Cleanup = { label: string; run: (page: Page) => Promise<void> };

type Fixtures = {
  /**
   * Opens a page in a brand-new browser context with no mutant and no client state from the test,
   * so whatever it reads came from the server. Used for every persistence oracle.
   */
  freshPage: () => Promise<Page>;
  /** A page in a new browser context with no session: a logged-out visitor. Closed after the test. */
  visitorPage: () => Promise<Page>;
  /** Unique, prefixed name for a course this test creates. */
  uniqueCourseName: (slug: string) => string;
  /**
   * Registers UI teardown. Runs after the test, pass or fail. A failed cleanup is logged and attached
   * but never fails the test; the janitor script removes leftovers before the next run.
   */
  cleanup: (label: string, run: (page: Page) => Promise<void>) => void;
  /** Passive watch on every context of the test: credentials in URLs (fails) and API errors (reported). */
  networkWatch: NetworkWatch;
};

const DESKTOP_DEVICE: Record<string, string> = { chromium: 'Desktop Chrome', firefox: 'Desktop Firefox', webkit: 'Desktop Safari' };

export const test = base.extend<Fixtures>({
  networkWatch: [async ({}, use, testInfo) => {
    const watch = new NetworkWatch();
    await use(watch);
    const leaks = await watch.report(testInfo);
    if (leaks.length) {
      throw new Error(`ORACLE:no-credentials-in-urls failed:\n${leaks.map((l) => `${l.detail}: ${l.url}`).join('\n')}`);
    }
  }, { auto: true }],

  context: async ({ context, networkWatch }, use) => {
    await context.route(isBlockedHost, (route) => route.abort());
    networkWatch.attach(context);
    await use(context);
  },

  freshPage: async ({ browser, networkWatch }, use, testInfo) => {
    const contexts: Awaited<ReturnType<typeof browser.newContext>>[] = [];
    await use(async () => {
      const context = await browser.newContext({
        ...testInfo.project.use,
        storageState: AUTH_STATE,
        serviceWorkers: 'block',
      });
      await context.route(isBlockedHost, (route) => route.abort());
      networkWatch.attach(context);
      contexts.push(context);
      return context.newPage();
    });
    await Promise.all(contexts.map((c) => c.close()));
  },

  visitorPage: async ({ browser, networkWatch }, use, testInfo) => {
    const contexts: Awaited<ReturnType<typeof browser.newContext>>[] = [];
    await use(async () => {
      const context = await browser.newContext({ ...testInfo.project.use, storageState: { cookies: [], origins: [] } });
      await context.route(isBlockedHost, (route) => route.abort());
      networkWatch.attach(context);
      contexts.push(context);
      return context.newPage();
    });
    await Promise.all(contexts.map((c) => c.close()));
  },

  uniqueCourseName: async ({}, use, testInfo) => {
    await use((slug: string) => courseName(slug, runContext(testInfo)));
  },

  cleanup: [async ({ browser }, use, testInfo) => {
    const tasks: Cleanup[] = [];
    await use((label, run) => {
      tasks.push({ label, run });
    });
    if (!tasks.length) return;
    // Teardown gets its own context, so a broken test page or an installed fault can't block it.
    // Desktop size whatever the project emulates: the page objects' delete path is the desktop layout.
    const desktop = devices[DESKTOP_DEVICE[browser.browserType().name()] ?? 'Desktop Chrome'];
    const context = await browser.newContext({ ...desktop, baseURL: testInfo.project.use.baseURL, storageState: AUTH_STATE, serviceWorkers: 'block' });
    await context.route(isBlockedHost, (route) => route.abort());
    const page = await context.newPage();
    for (const task of tasks.reverse()) {
      try {
        await task.run(page);
      } catch (err) {
        const message = `cleanup "${task.label}" failed: ${(err as Error).message}`;
        console.warn(message);
        testInfo.annotations.push({ type: 'cleanup-failed', description: message });
      }
    }
    await context.close();
  }, { timeout: 120_000 }], // teardown has its own budget, so a slow test can't strand its course
});

function runContext(testInfo: TestInfo) {
  return {
    runId: process.env.GITHUB_RUN_ID ?? `local${Date.now().toString(36)}`,
    shard: testInfo.config.shard?.current ?? 1,
    worker: testInfo.parallelIndex,
  };
}

/** Adds the requirement annotation that scripts/traceability.ts builds its table from. */
export function requirement(id: string): { type: string; description: string } {
  if (!/^REQ-[A-Z0-9-]+$/.test(id)) throw new Error(`Requirement id "${id}" must look like REQ-CREATE-1.`);
  return { type: 'requirement', description: id };
}

export { expect } from '@playwright/test';
