import { test, expect, oracle, requirement } from '../../src/fixtures';
import { OutlineBuilderPage } from '../../src/pages/OutlineBuilderPage';
import { CoursesListPage } from '../../src/pages/CoursesListPage';
import { deleteCourseLater } from '../../src/fixtures/journeys';

/** No generation is triggered here, so these cost no AI calls. */
test.describe('CUJ-4 input validation', {
  tag: ['@live', '@regression', '@cuj-4', '@cross-browser', '@phone'],
  annotation: requirement('REQ-VALIDATION'),
}, () => {
  test('empty title and description are rejected without calling the AI', async ({ page }) => {
    const outline = new OutlineBuilderPage(page);
    const generationCalls: string[] = [];
    page.on('request', (r) => {
      if ((r.postData() ?? '').includes('"operationName":"CreatePromptExecution"')) generationCalls.push(r.url());
    });
    await outline.open();
    await outline.buildButton.click();

    await oracle('validation-shown', async () => {
      await expect(outline.titleRequired).toBeVisible();
      await expect(outline.descriptionRequired).toBeVisible();
      await expect(outline.nameInput).toHaveAttribute('aria-invalid', 'true');
      await expect(outline.promptInput).toHaveAttribute('aria-invalid', 'true');
    });
    await oracle('no-generation-request', async () => {
      await expect(outline.previewTree).toBeHidden();
      expect(generationCalls).toEqual([]);
    });
  });

  test('a title without a description is rejected', async ({ page, uniqueCourseName }) => {
    const outline = new OutlineBuilderPage(page);
    await outline.open();
    await outline.nameInput.fill(uniqueCourseName('cuj4-no-description'));
    await outline.buildButton.click();
    await oracle('validation-shown', async () => {
      await expect(outline.descriptionRequired).toBeVisible();
      await expect(outline.titleRequired).toBeHidden();
    });
  });

  test('"Create course" with a title but no description creates nothing', {
    tag: ['@known-issue'],
    annotation: { type: 'known-issue', description: 'FIND-2' },
  }, async ({ page, freshPage, uniqueCourseName, cleanup }) => {
    // Known issue FIND-2 (shared privately). Expected to fail; it turns red once the app changes.
    test.fail();
    const outline = new OutlineBuilderPage(page);
    const name = uniqueCourseName('cuj4-empty-create');
    await outline.open();
    await outline.nameInput.fill(name);
    await outline.createButton.click();

    // If the app does create a course anyway, it navigates to the builder: delete it afterwards
    // and let the oracle fail. A short negative wait is the only way to see a navigation that shouldn't happen.
    const navigated = await page.waitForURL(/\/manage\/courses\/\d+/, { timeout: 5_000 }).then(() => true, () => false);
    const created = navigated ? /\/manage\/courses\/(\d+)/.exec(page.url())?.[1] : undefined;
    if (created) deleteCourseLater(cleanup, created);

    await oracle('no-course-created', async () => {
      await expect(page).toHaveURL(/\/hub\/courses\/outline/);
      await expect(outline.descriptionRequired).toBeVisible();
      const list = new CoursesListPage(await freshPage());
      await list.open();
      expect(await list.courseNames()).not.toContain(name);
    });
  });
});
