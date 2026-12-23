import { test, expect, oracle, requirement } from '../../src/fixtures';
import { createScratchCourse } from '../../src/fixtures/journeys';
import { CourseBuilderPage } from '../../src/pages/CourseBuilderPage';
import { diffTrees, formatDifferences } from '../../src/oracles/curriculum';

/** Chapters need a curriculum but not the AI, so this starts from scratch and costs no generations. */
test.describe.configure({ lock: 'scratch-course', timeout: 180_000 });

test('CUJ-14 chapters: add, reorder and delete persist, and deleting a chapter removes its lessons', {
  tag: ['@live', '@regression', '@cuj-14'],
  annotation: requirement('REQ-CHAPTERS'),
}, async ({ page, freshPage, uniqueCourseName, cleanup }) => {
  const { courseId } = await createScratchCourse(page, uniqueCourseName('cuj14-chapters'), cleanup);
  const builder = new CourseBuilderPage(page);
  // Observed: a blank course starts with "Untitled chapter" holding one lesson, "Untitled lessons".

  await test.step('add a chapter at the end and one below the first', async () => {
    await builder.addChapter('Chapter C');
    await builder.addChapterBelow('Untitled chapter', 'Chapter B');
  });

  await test.step('give Chapter B a lesson', () => builder.addLesson(1, 'Lesson in B'));

  await test.step('move Chapter C above Chapter B', () => builder.moveChapterByKeyboard('Chapter C', -1));

  const expectedBeforeDelete = {
    chapters: [
      { title: 'Untitled chapter', lessons: [{ title: 'Untitled lessons' }] },
      { title: 'Chapter C', lessons: [] },
      { title: 'Chapter B', lessons: [{ title: 'Lesson in B' }] },
    ],
  };
  await oracle('order-persisted', async () => {
    const reader = new CourseBuilderPage(await freshPage());
    await reader.open(courseId);
    const diffs = diffTrees(expectedBeforeDelete, await reader.readTree());
    expect(diffs, formatDifferences(diffs)).toEqual([]);
  });

  await test.step('delete Chapter B, which has a lesson', () => builder.deleteChapter('Chapter B'));

  await oracle('delete-persisted-with-its-lessons', async () => {
    const reader = new CourseBuilderPage(await freshPage());
    await reader.open(courseId);
    const tree = await reader.readTree();
    const diffs = diffTrees({ chapters: expectedBeforeDelete.chapters.slice(0, 2) }, tree);
    expect(diffs, formatDifferences(diffs)).toEqual([]);
    await expect(reader.curriculum.getByRole('link', { name: 'Lesson in B', exact: true })).toHaveCount(0);
  });
});
