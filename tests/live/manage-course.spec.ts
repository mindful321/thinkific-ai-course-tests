import { test, expect, oracle, requirement } from '../../src/fixtures';
import { createScratchCourse } from '../../src/fixtures/journeys';
import { CourseBuilderPage } from '../../src/pages/CourseBuilderPage';
import { CoursesListPage } from '../../src/pages/CoursesListPage';
import { applyEdits, diffTrees, formatDifferences } from '../../src/oracles/curriculum';

/** These journeys need a curriculum but not the AI, so they start from scratch and cost no generations. */

// Creating several blank courses at once on the one shared account was unreliable.
// The lock runs these one at a time while the rest of the suite stays parallel.
// Several saves and a fresh-context read-back each; waiting for the lock counts too, so allow 3 minutes.
test.describe.configure({ lock: 'scratch-course', timeout: 180_000 });

test('CUJ-10 create from scratch: a blank course with no AI chapters', {
  tag: ['@live', '@regression', '@cuj-10'],
  annotation: requirement('REQ-SCRATCH'),
}, async ({ page, freshPage, uniqueCourseName, cleanup }) => {
  const name = uniqueCourseName('cuj10-scratch');
  const { courseId } = await createScratchCourse(page, name, cleanup);

  await oracle('blank-structure', async () => {
    const reader = new CourseBuilderPage(await freshPage());
    await reader.open(courseId);
    // Observed in discovery: one placeholder chapter with one placeholder lesson.
    expect(await reader.readTree()).toEqual({
      chapters: [{ title: 'Untitled chapter', lessons: [{ title: 'Untitled lessons' }] }],
    });
  });
});

test('CUJ-7 reorder lessons by keyboard: the new order persists', {
  tag: ['@live', '@regression', '@cuj-7'],
  annotation: requirement('REQ-REORDER'),
}, async ({ page, freshPage, uniqueCourseName, cleanup }) => {
  const { courseId } = await createScratchCourse(page, uniqueCourseName('cuj7-reorder'), cleanup);
  const builder = new CourseBuilderPage(page);
  const stamp = Date.now().toString(36);
  await builder.addLesson(0, `Second ${stamp}`);
  await builder.addLesson(0, `Third ${stamp}`);
  const before = await builder.readTree();

  await builder.moveLessonByKeyboard('Untitled lessons', 2);
  const expected = applyEdits(before, [{ op: 'move-lesson', chapter: 0, from: 0, to: 2 }]);

  await oracle('order', async () => {
    const reader = new CourseBuilderPage(await freshPage());
    await reader.open(courseId);
    const diffs = diffTrees(expected, await reader.readTree());
    expect(diffs, formatDifferences(diffs)).toEqual([]);
  });
});

test('CUJ-8 delete a course: it is gone after reload', {
  tag: ['@live', '@regression', '@cuj-8'],
  annotation: requirement('REQ-DELETE'),
}, async ({ page, freshPage, uniqueCourseName, cleanup }) => {
  const name = uniqueCourseName('cuj8-delete');
  const { markDeleted } = await createScratchCourse(page, name, cleanup);
  const builder = new CourseBuilderPage(page);

  await builder.deleteCourse();
  markDeleted();

  await oracle('absent-after-reload', async () => {
    const list = new CoursesListPage(await freshPage());
    await list.open();
    expect(await list.courseNames()).not.toContain(name);
  });
});

test('CUJ-6 lesson content: text added to a lesson is still there after reload', {
  tag: ['@live', '@regression', '@cuj-6'],
  annotation: requirement('REQ-LESSON-CONTENT'),
}, async ({ page, freshPage, uniqueCourseName, cleanup }) => {
  await createScratchCourse(page, uniqueCourseName('cuj6-content'), cleanup);
  const builder = new CourseBuilderPage(page);
  const text = `Proofing takes patience ${Date.now().toString(36)}.`;

  await builder.openLesson('Untitled lessons');
  await builder.addTextBlock(text);
  const lessonUrl = page.url();

  await oracle('content-persisted', async () => {
    const fresh = await freshPage();
    await fresh.goto(lessonUrl);
    const reader = new CourseBuilderPage(fresh);
    await expect(reader.textBlocks.first()).toBeVisible({ timeout: 30_000 });
    expect(await reader.readTextBlocks()).toEqual([text]);
  });
});
