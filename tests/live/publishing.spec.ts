import { Browser, Page } from '@playwright/test';
import { test, expect, oracle, requirement } from '../../src/fixtures';
import { env } from '../../config/env';
import { createAiCourse, createScratchCourse } from '../../src/fixtures/journeys';
import { CourseBuilderPage } from '../../src/pages/CourseBuilderPage';
import { CourseLandingPage } from '../../src/pages/CourseLandingPage';
import { diffTrees, formatDifferences } from '../../src/oracles/curriculum';
import { GOLDEN_PROMPTS } from '../../src/data/prompts';

/** A logged-out visitor: no saved session, so this is what a prospective learner sees. */
async function visitorPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ baseURL: env.baseUrl, storageState: { cookies: [], origins: [] } });
  return context.newPage();
}

test('CUJ-13 publish an AI course: visitors see exactly what the instructor built, and unpublishing hides it', {
  tag: ['@live', '@regression', '@cuj-13'],
  annotation: requirement('REQ-PUBLISH'),
}, async ({ page, browser, uniqueCourseName, cleanup }) => {
  // One generation, publish, a full read of the public page and unpublish.
  test.setTimeout(240_000);
  const name = uniqueCourseName('cuj13-publish');
  const { courseId } = await createAiCourse(page, name, GOLDEN_PROMPTS.houseplants, cleanup);
  const builder = new CourseBuilderPage(page);
  await builder.waitForCurriculum();
  const built = await builder.readTree();
  // Unpublish before the course is deleted, even if an assertion below fails.
  let published = false;
  cleanup('unpublish course', async (cleanupPage) => {
    if (!published) return;
    const b = new CourseBuilderPage(cleanupPage);
    await b.open(courseId);
    await b.unpublish();
  });

  const landingPath = await test.step('publish now', async () => {
    const path = await builder.publishNow();
    published = true;
    return path;
  });

  const visitor = await visitorPage(browser);
  const landing = new CourseLandingPage(visitor);

  await oracle('visitor-sees-built-curriculum', async () => {
    await landing.open(landingPath);
    await expect(landing.title).toHaveText(name);
    const shown = await landing.readCurriculum();
    const diffs = diffTrees(built, shown);
    expect(diffs, formatDifferences(diffs)).toEqual([]);
    const lessonTotal = built.chapters.reduce((n, c) => n + c.lessons.length, 0);
    expect(await landing.lessonCount()).toBe(lessonTotal);
  });

  await test.step('unpublish', async () => {
    await builder.unpublish();
    published = false;
  });

  await oracle('visitor-no-longer-sees-curriculum', async () => {
    // Observed: the page stays reachable but drops the curriculum and shows a placeholder.
    await landing.open(landingPath);
    expect(await landing.lessonCount()).toBe(0);
    for (const chapter of built.chapters.slice(0, 3)) {
      await expect(landing.curriculum.getByRole('heading', { name: chapter.title, exact: true })).toBeHidden();
    }
  });
  await visitor.context().close();
});

test.describe('publishing checks on a blank course', () => {
  test.describe.configure({ lock: 'scratch-course', timeout: 180_000 });

  test('clicking "Review" in the publish dialog opens the empty lesson', {
    tag: ['@live', '@regression', '@known-issue'],
    annotation: requirement('REQ-PUBLISH'),
  }, async ({ page, uniqueCourseName, cleanup }) => {
    test.fail(true, 'Known product issue, reported privately.');
    await createScratchCourse(page, uniqueCourseName('publish-review-link'), cleanup);
    const builder = new CourseBuilderPage(page);

    await test.step('first lesson has content, a second lesson is empty', async () => {
      await builder.renameLesson('Untitled lessons', 'Lesson with content');
      await builder.openLesson('Lesson with content');
      await builder.addTextBlock('Some content.');
      await builder.addLesson(0, 'Empty lesson');
      // Adding a lesson opens it; go back to the first so the click has to move to the empty one.
      await builder.openLesson('Lesson with content');
    });

    const dialog = await builder.openPublishDialog();
    await expect(dialog.getByText(/Review empty content/i)).toBeVisible();

    await test.step('click "Review", as a person would', () => dialog.getByRole('link', { name: 'Review' }).click());

    await oracle('empty-lesson-opened', async () => {
      await expect(dialog).toBeHidden();
      await expect(builder.frame.getByRole('button', { name: 'Edit lesson title: Empty lesson', exact: true })).toBeVisible({ timeout: 10_000 });
    });
  });
});
