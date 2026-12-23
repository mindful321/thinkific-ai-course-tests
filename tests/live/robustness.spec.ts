import { Browser, Page } from '@playwright/test';
import { test, expect, oracle, requirement } from '../../src/fixtures';
import { env } from '../../config/env';
import { createScratchCourse, deleteCourseLater } from '../../src/fixtures/journeys';
import { stubGeneration, fixtureOutline } from '../../src/fixtures/ai-stub';
import { OutlineBuilderPage } from '../../src/pages/OutlineBuilderPage';
import { CourseBuilderPage } from '../../src/pages/CourseBuilderPage';
import { CourseLandingPage } from '../../src/pages/CourseLandingPage';
import { CoursesListPage } from '../../src/pages/CoursesListPage';
import { GOLDEN_PROMPTS } from '../../src/data/prompts';

/**
 * Session, concurrency, limits and publishing edge cases. None of these needs a real AI generation:
 * outlines come from the recording (src/fixtures/ai-stub.ts) and the rest start from scratch.
 */

/** A browser context with its own copy of the saved session, so signing it out can't affect other tests. */
async function ownSession(page: Page, browser: Browser): Promise<Page> {
  const context = await browser.newContext({ baseURL: env.baseUrl, storageState: await page.context().storageState() });
  return context.newPage();
}

/** A logged-out visitor. */
async function visitorPage(browser: Browser): Promise<Page> {
  const context = await browser.newContext({ baseURL: env.baseUrl, storageState: { cookies: [], origins: [] } });
  return context.newPage();
}

test('CUJ-17 the session ends mid-task: the user keeps their input, nothing is created, and an error is shown', {
  tag: ['@live', '@regression', '@cuj-17'],
  annotation: requirement('REQ-SESSION'),
}, async ({ page, browser, freshPage, networkWatch, uniqueCourseName }, testInfo) => {
  networkWatch.expectInjectedFailure('CreatePromptExecution');
  const name = uniqueCourseName('cuj17-session');
  const own = await ownSession(page, browser);
  const outline = new OutlineBuilderPage(own);
  await outline.open();
  await outline.fill(name, GOLDEN_PROMPTS.sourdough.description);

  await test.step('the session ends (cookies cleared in this context only)', () => own.context().clearCookies());
  await outline.buildButton.click();

  await oracle('input-kept-and-error-shown', async () => {
    await expect(outline.generationError).toBeVisible();
    await expect(outline.nameInput).toHaveValue(name);
    await expect(outline.promptInput).toHaveValue(GOLDEN_PROMPTS.sourdough.description);
  });
  await oracle('nothing-created', async () => {
    const list = new CoursesListPage(await freshPage());
    await list.open();
    expect(await list.courseNames()).not.toContain(name);
  });
  // Report only.
  const message = await outline.generationError.innerText();
  testInfo.annotations.push({ type: 'observation', description: `message mentions signing in: ${/sign in|log in|session/i.test(message)}` });
  await own.context().close();
});

test('CUJ-18 editing the title after Build: the course is created with the title shown on screen', {
  tag: ['@live', '@regression', '@cuj-18', '@known-issue'],
  annotation: requirement('REQ-CREATE-AI'),
}, async ({ page, freshPage, uniqueCourseName, cleanup }) => {
  test.fail(true, 'Known product issue, reported privately.');
  const first = uniqueCourseName('cuj18-first-title');
  const second = uniqueCourseName('cuj18-second-title');
  const outline = new OutlineBuilderPage(page);
  await outline.open();
  await outline.fill(first, GOLDEN_PROMPTS.sourdough.description);
  await stubGeneration(page, 'fixture');
  await outline.build();

  await test.step('type a new title, then Create without rebuilding', async () => {
    await outline.nameInput.clear();
    await outline.nameInput.pressSequentially(second);
    await expect(outline.nameInput).toHaveValue(second);
  });
  const courseId = await outline.create();
  deleteCourseLater(cleanup, courseId);

  await oracle('saved-title-is-the-one-shown', async () => {
    const reader = new CourseBuilderPage(await freshPage());
    await reader.open(courseId);
    expect(await reader.courseName()).toBe(second);
    expect(await reader.readTree()).toEqual(fixtureOutline());
  });
});

test.describe('scratch-course edge cases', () => {
  // Blank courses are created one at a time (see manage-course.spec.ts).
  test.describe.configure({ lock: 'scratch-course', timeout: 240_000 });

  test('CUJ-19 two tabs rename the same lesson: one of the two names is saved, never a mix', {
    tag: ['@live', '@regression', '@cuj-19'],
    annotation: requirement('REQ-CONCURRENT'),
  }, async ({ page, freshPage, uniqueCourseName, cleanup }, testInfo) => {
    const { courseId } = await createScratchCourse(page, uniqueCourseName('cuj19-two-tabs'), cleanup);
    const tabA = new CourseBuilderPage(page);
    const tabB = new CourseBuilderPage(await page.context().newPage());
    await tabB.open(courseId);

    await test.step('tab A renames, then tab B (still showing the old name) renames', async () => {
      await tabA.renameLesson('Untitled lessons', 'Renamed in tab A');
      await tabB.renameLesson('Untitled lessons', 'Renamed in tab B');
    });

    await oracle('one-name-saved', async () => {
      const reader = new CourseBuilderPage(await freshPage());
      await reader.open(courseId);
      const saved = (await reader.readTree()).chapters[0].lessons[0].title;
      expect(['Renamed in tab A', 'Renamed in tab B']).toContain(saved);
      // Report only.
      testInfo.annotations.push({ type: 'observation', description: `saved: ${saved}` });
    });
  });

  test('CUJ-19 a lesson added to a chapter another tab deleted: the user is told it failed', {
    tag: ['@live', '@regression', '@cuj-19', '@known-issue'],
    annotation: requirement('REQ-CONCURRENT'),
  }, async ({ page, freshPage, uniqueCourseName, cleanup }) => {
    test.fail(true, 'Known product issue, reported privately.');
    const { courseId } = await createScratchCourse(page, uniqueCourseName('cuj19-deleted-chapter'), cleanup);
    const tabA = new CourseBuilderPage(page);
    await tabA.addChapter('Chapter to delete');
    const tabB = new CourseBuilderPage(await page.context().newPage());
    await tabB.open(courseId);
    await tabB.deleteChapter('Chapter to delete');

    await test.step('tab A, not yet refreshed, adds a lesson to the deleted chapter', async () => {
      await tabA.curriculum.getByRole('button', { name: 'Add lesson' }).nth(1).click();
      await tabA.curriculum.getByRole('textbox', { name: 'New lesson name' }).fill('Orphan lesson');
      await tabA.curriculum.getByRole('button', { name: 'Save' }).click();
    });

    await oracle('failure-shown', async () => {
      await expect(tabA.frame.getByRole('alert').or(page.getByRole('alert')).filter({ hasText: /./ }).first()).toBeVisible({ timeout: 10_000 });
    });
    await oracle('nothing-orphaned', async () => {
      const reader = new CourseBuilderPage(await freshPage());
      await reader.open(courseId);
      await expect(reader.curriculum.getByRole('link', { name: 'Orphan lesson' })).toHaveCount(0);
    });
  });

  test('CUJ-20 lesson and chapter names at their limits', {
    tag: ['@live', '@regression', '@cuj-20', '@boundary'],
    annotation: requirement('REQ-NAME-BOUNDARY'),
  }, async ({ page, freshPage, uniqueCourseName, cleanup }) => {
    const { courseId } = await createScratchCourse(page, uniqueCourseName('cuj20-name-limits'), cleanup);
    const builder = new CourseBuilderPage(page);
    const max = 'L'.repeat(255);
    const chapterMax = 'C'.repeat(255);

    await oracle('empty-and-spaces-keep-the-old-name', async () => {
      for (const value of ['', '   ']) {
        const box = await openRename(builder, 'Lesson actions for Untitled lessons', 'Rename lesson', 'New lesson name');
        await box.fill(value);
        await box.press('Enter');
        await expect(box).toBeHidden();
        await expect(builder.curriculum.getByRole('link', { name: 'Untitled lessons', exact: true })).toBeVisible();
      }
    });
    await oracle('255-characters-saved-whole', async () => {
      await builder.renameLesson('Untitled lessons', max);
      await builder.renameChapter('Untitled chapter', chapterMax);
    });
    await oracle('a-256th-character-is-refused', async () => {
      // The 256th character is typed as a key press, so a maxlength on the box applies as it would for a
      // person. Either the box doesn't take it, or Save is refused with a message naming the 255 limit.
      for (const [menu, item, boxName] of [
        [`Lesson actions for ${max}`, 'Rename lesson', 'New lesson name'],
        [`Chapter actions for ${chapterMax}`, 'Rename chapter', 'New chapter name'],
      ] as const) {
        const box = await openRename(builder, menu, item, boxName);
        await box.fill(boxName === 'New lesson name' ? max : chapterMax);
        await box.press('End');
        await box.press('X');
        const typed = await box.inputValue();
        if (typed.length === 256) {
          await box.press('Enter');
          // Observed wording differs: lessons say "...must be 255 characters or less", chapters "255 characters max".
          await expect(builder.curriculum.getByText(/255 characters/).first()).toBeVisible();
        }
        test.info().annotations.push({
          type: 'observation',
          description: `${boxName}: ${typed.length === 256 ? 'took the key, refused on save' : 'box stopped at 255'}`,
        });
        await box.press('Escape');
      }
    });
    await oracle('saved-names-after-reload', async () => {
      const reader = new CourseBuilderPage(await freshPage());
      await reader.open(courseId);
      expect(await reader.readTree()).toEqual({ chapters: [{ title: chapterMax, lessons: [{ title: max }] }] });
    });
  });

  test('CUJ-21 edits to a published course reach visitors only after "Publish changes"', {
    tag: ['@live', '@regression', '@cuj-21'],
    annotation: requirement('REQ-PUBLISH'),
  }, async ({ page, browser, uniqueCourseName, cleanup }) => {
    await createScratchCourse(page, uniqueCourseName('cuj21-publish-edits'), cleanup);
    const builder = new CourseBuilderPage(page);
    // No unpublish in cleanup: observed, deleting a published course with no enrolments works.
    const landingPath = await builder.publishNow();
    await builder.renameLesson('Untitled lessons', 'Edited after publishing');
    const visitor = new CourseLandingPage(await visitorPage(browser));

    await oracle('visitor-still-sees-published-version', async () => {
      await expect(builder.publishChangesButton).toBeVisible();
      await visitor.open(landingPath);
      expect(await visitor.readCurriculum()).toEqual({ chapters: [{ title: 'Untitled chapter', lessons: [{ title: 'Untitled lessons' }] }] });
    });

    await test.step('publish the changes', () => builder.publishChanges());

    await oracle('visitor-sees-the-edit', async () => {
      await visitor.open(landingPath);
      expect(await visitor.readCurriculum()).toEqual({ chapters: [{ title: 'Untitled chapter', lessons: [{ title: 'Edited after publishing' }] }] });
    });
  });

  test('CUJ-21 after "Publish changes", the builder no longer shows changes as pending', {
    tag: ['@live', '@regression', '@cuj-21', '@known-issue'],
    annotation: requirement('REQ-PUBLISH'),
  }, async ({ page, uniqueCourseName, cleanup }) => {
    test.fail(true, 'Known product issue, reported privately.');
    const { courseId } = await createScratchCourse(page, uniqueCourseName('cuj21-pending-state'), cleanup);
    const builder = new CourseBuilderPage(page);
    await builder.publishNow();
    await builder.renameLesson('Untitled lessons', 'Edited after publishing');
    await builder.publishChanges();

    await oracle('nothing-pending-after-reload', async () => {
      // Allow the publish job time to settle: reload until the button goes, up to 30 s.
      await expect(async () => {
        await builder.open(courseId);
        await expect(builder.publishChangesButton).toBeHidden({ timeout: 2_000 });
      }).toPass({ timeout: 30_000 });
    });
  });
});

async function openRename(builder: CourseBuilderPage, menuName: string, item: string, box: string) {
  await builder.curriculum.getByRole('button', { name: menuName, exact: true }).click();
  await builder.frame.getByRole('menuitem', { name: item }).click();
  return builder.curriculum.getByRole('textbox', { name: box });
}
