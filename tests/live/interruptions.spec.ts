import { Page } from '@playwright/test';
import { test, expect, oracle, requirement } from '../../src/fixtures';
import { OutlineBuilderPage } from '../../src/pages/OutlineBuilderPage';
import { CoursesListPage } from '../../src/pages/CoursesListPage';
import { checkStructure } from '../../src/oracles/curriculum';
import { GOLDEN_PROMPTS } from '../../src/data/prompts';
import { deleteCourseLater } from '../../src/fixtures/journeys';

/**
 * What happens when the user doesn't wait for the AI. Each test starts one real generation.
 * Observed in discovery: generation runs on the server for 8 to 20 s, and nothing is created until "Create course".
 */

/** Course ids on the admin list whose card name is exactly `name`, read in a fresh browser context. */
async function courseIdsNamed(page: Page, name: string): Promise<string[]> {
  const list = new CoursesListPage(page);
  await list.open();
  if (!(await list.grid.isVisible())) return [];
  const cards = await list.grid.locator('[data-qa^="courses-card-grid-card-"]').evaluateAll((els) =>
    els.map((e) => ({
      id: atob(e.getAttribute('data-qa')!.replace('courses-card-grid-card-', '')).replace('Course-', ''),
      name: (e.querySelector('h2')?.textContent ?? '').trim(),
    })),
  );
  return cards.filter((c) => c.name === name).map((c) => c.id);
}

/**
 * A generation the page walked away from can still finish on the server, and nothing on the page
 * signals it. So these checks deliberately wait a fixed time (longer than the 8 to 20 s observed) before looking.
 */
function letAbandonedGenerationFinish(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 30_000));
}

test('CUJ-11 double-clicking "Create course" makes exactly one course', {
  tag: ['@live', '@regression', '@cuj-11'],
  annotation: requirement('REQ-CREATE-ONCE'),
}, async ({ page, freshPage, uniqueCourseName, cleanup }) => {
  test.slow();
  const name = uniqueCourseName('cuj11-double-create');
  const outline = new OutlineBuilderPage(page);
  const createRequests: string[] = [];
  page.on('request', (r) => {
    if ((r.postData() ?? '').includes('"operationName":"CreateCourse"')) createRequests.push(r.url());
  });
  await outline.open();
  await outline.fill(name, GOLDEN_PROMPTS.houseplants.description);
  await outline.build();

  await test.step('double-click Create', async () => {
    await outline.createButton.dblclick();
    await page.waitForURL(/\/manage\/courses\/\d+/, { timeout: 60_000 });
  });

  await oracle('one-create-request', async () => {
    expect(createRequests, 'CreateCourse requests sent').toHaveLength(1);
  });
  await oracle('one-course-exists', async () => {
    const ids = await courseIdsNamed(await freshPage(), name);
    for (const id of ids) deleteCourseLater(cleanup, id);
    expect(ids, `courses named ${name}`).toHaveLength(1);
  });
});

test.describe('CUJ-12 interrupting the AI while it builds', {
  tag: ['@live', '@regression', '@cuj-12'],
  annotation: requirement('REQ-INTERRUPT'),
}, () => {
  test.slow();

  test('refreshing the page: no course is created and the form works again', async ({ page, freshPage, uniqueCourseName, cleanup }, testInfo) => {
    const name = uniqueCourseName('cuj12-refresh');
    const outline = new OutlineBuilderPage(page);
    await outline.open();
    await outline.fill(name, GOLDEN_PROMPTS.houseplants.description);
    await outline.buildButton.click();
    await expect(outline.loading).toBeVisible();

    await test.step('refresh while building', () => page.reload());

    await oracle('form-usable', async () => {
      await expect(outline.loading).toBeHidden();
      await expect(outline.buildButton).toHaveText('Build curriculum');
      await expect(outline.buildButton).toBeEnabled();
      await expect(outline.previewTree).toBeHidden();
    });
    // Report only: observed, the typed title and description are cleared, with no warning before leaving.
    testInfo.annotations.push({
      type: 'observation',
      description: `after refresh: title ${(await outline.nameInput.inputValue()) ? 'kept' : 'cleared'}, description ${(await outline.promptInput.inputValue()) ? 'kept' : 'cleared'}`,
    });
    await oracle('nothing-created', async () => {
      await letAbandonedGenerationFinish();
      const ids = await courseIdsNamed(await freshPage(), name);
      for (const id of ids) deleteCourseLater(cleanup, id);
      expect(ids).toEqual([]);
    });
  });

  test('going back: no course is created behind the user\'s back', async ({ page, freshPage, uniqueCourseName, cleanup }) => {
    const name = uniqueCourseName('cuj12-back');
    const outline = new OutlineBuilderPage(page);
    await new CoursesListPage(page).open();
    await outline.open();
    await outline.fill(name, GOLDEN_PROMPTS.houseplants.description);
    await outline.buildButton.click();
    await expect(outline.loading).toBeVisible();

    await test.step('press Back while building', () => page.goBack());

    await oracle('previous-page-shown', async () => {
      await expect(page).toHaveURL(/\/manage\/courses\/?$/);
      await expect(new CoursesListPage(page).grid.or(new CoursesListPage(page).emptyStateCreate)).toBeVisible();
    });
    await oracle('nothing-created', async () => {
      await letAbandonedGenerationFinish();
      const ids = await courseIdsNamed(await freshPage(), name);
      for (const id of ids) deleteCourseLater(cleanup, id);
      expect(ids).toEqual([]);
    });
  });

  test('losing the connection: the build finishes once the connection is back', async ({ page, context, uniqueCourseName }) => {
    const name = uniqueCourseName('cuj12-offline');
    const outline = new OutlineBuilderPage(page);
    await outline.open();
    await outline.fill(name, GOLDEN_PROMPTS.houseplants.description);
    await outline.buildButton.click();
    await expect(outline.loading).toBeVisible();

    await test.step('go offline for 20 seconds', async () => {
      await context.setOffline(true);
      // Deliberate: longer than a normal generation, so the page has to cope with replies not arriving.
      await new Promise((resolve) => setTimeout(resolve, 20_000));
    });

    await oracle('still-waiting-while-offline', async () => {
      // Observed: the page keeps waiting rather than failing or losing the input.
      await expect(outline.nameInput).toHaveValue(name);
      await expect(outline.previewTree).toBeHidden();
    });

    await test.step('come back online', () => context.setOffline(false));

    await oracle('build-completes', async () => {
      await outline.waitForBuild();
      expect(checkStructure(await outline.readPreview())).toEqual([]);
    });
    // Nothing to clean up: the course is never created.
  });
});
