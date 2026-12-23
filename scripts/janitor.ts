/**
 * Deletes leftover test courses (names starting with e2e-) through the UI, before a run starts.
 * UI teardown can fail; this catches what it missed. Usage: npm run janitor [-- --dry-run]
 * Course ids come from the course card test id courses-card-grid-card-<base64 "Course-<id>">,
 * observed in discovery.
 */
import { chromium, selectors } from '@playwright/test';
import * as fs from 'fs';
import { AUTH_STATE, env } from '../config/env';
import { isBlockedHost } from '../config/network';
import { COURSE_PREFIX } from '../src/fixtures/naming';
import { CoursesListPage } from '../src/pages/CoursesListPage';
import { CourseBuilderPage } from '../src/pages/CourseBuilderPage';

async function main(): Promise<void> {
  const dryRun = process.argv.includes('--dry-run');
  if (!env.baseUrl || !fs.existsSync(AUTH_STATE)) {
    console.log('[janitor] Skipped: no base URL or saved session (run the live lane once to sign in).');
    return;
  }
  // Outside the test runner the config's testIdAttribute doesn't apply; the page objects need it.
  selectors.setTestIdAttribute('data-qa');
  const browser = await chromium.launch();
  try {
    const context = await browser.newContext({ baseURL: env.baseUrl, storageState: AUTH_STATE, serviceWorkers: 'block' });
    await context.route(isBlockedHost, (route) => route.abort());
    const page = await context.newPage();
    page.context().setDefaultTimeout(30_000);
    const list = new CoursesListPage(page);
    await list.open();
    const cards = await list.grid.locator('[data-qa^="courses-card-grid-card-"]').evaluateAll((els) =>
      els.map((e) => ({
        id: atob(e.getAttribute('data-qa')!.replace('courses-card-grid-card-', '')).replace('Course-', ''),
        name: (e.querySelector('h2')?.textContent ?? '').trim(),
      })),
    );
    const leftovers = cards.filter((c) => c.name.startsWith(COURSE_PREFIX));
    console.log(`[janitor] ${leftovers.length} leftover test course(s) of ${cards.length}.`);
    for (const course of leftovers) {
      console.log(`[janitor] ${dryRun ? 'would delete' : 'deleting'} ${course.id}`);
      if (dryRun) continue;
      const builder = new CourseBuilderPage(page);
      await builder.open(course.id);
      await builder.deleteCourse();
    }
  } finally {
    await browser.close();
  }
}

main().catch((err) => {
  // Never block a run: a failed sweep is logged and the suite's own cleanup still runs.
  console.warn(`[janitor] failed: ${(err as Error).message}`);
});
