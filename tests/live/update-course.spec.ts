import { test, expect, oracle, requirement } from '../../src/fixtures';
import { createAiCourse } from '../../src/fixtures/journeys';
import { CourseBuilderPage } from '../../src/pages/CourseBuilderPage';
import { applyEdits, diffTrees, EditOp, formatDifferences } from '../../src/oracles/curriculum';
import { GOLDEN_PROMPTS } from '../../src/data/prompts';

test('CUJ-2 update an AI-generated course: edits persist exactly', {
  tag: ['@live', '@smoke', '@regression', '@cuj-2', '@cross-browser'],
  annotation: requirement('REQ-UPDATE-OUTLINE'),
}, async ({ page, freshPage, uniqueCourseName, cleanup }) => {
  test.slow();

  const { courseId } = await test.step('create an AI course to edit', () =>
    createAiCourse(page, uniqueCourseName('cuj2-update'), GOLDEN_PROMPTS.watercolor, cleanup));

  const builder = new CourseBuilderPage(page);
  await builder.waitForCurriculum();
  const before = await builder.readTree();
  expect(before.chapters.length, 'precondition: at least 2 chapters to edit').toBeGreaterThanOrEqual(2);

  // Pick nodes from whatever the model produced; the expected tree is computed, never hard-coded.
  const lastChapter = before.chapters.length - 1;
  const first = before.chapters[0];
  const last = before.chapters[lastChapter];
  const stamp = Date.now().toString(36);
  const ops: EditOp[] = [
    { op: 'rename-lesson', chapter: 0, lesson: 0, title: `Renamed lesson ${stamp}` },
    { op: 'add-lesson', chapter: lastChapter, title: `Added lesson ${stamp}` },
    { op: 'delete-lesson', chapter: 0, lesson: first.lessons.length - 1 },
    { op: 'rename-chapter', chapter: lastChapter, title: `Renamed chapter ${stamp}` },
  ];
  expect(first.lessons.length, 'precondition: first chapter has 2+ lessons').toBeGreaterThanOrEqual(2);

  await test.step('rename a lesson', () => builder.renameLesson(first.lessons[0].title, `Renamed lesson ${stamp}`));

  await test.step('add a lesson', () => builder.addLesson(lastChapter, `Added lesson ${stamp}`));

  await test.step('delete a lesson', () => builder.deleteLesson(first.lessons[first.lessons.length - 1].title));

  await test.step('rename a chapter', () => builder.renameChapter(last.title, `Renamed chapter ${stamp}`));

  const expected = applyEdits(before, ops);

  await oracle('tree-equals-expected', async () => {
    const reader = new CourseBuilderPage(await freshPage());
    await reader.open(courseId);
    const diffs = diffTrees(expected, await reader.readTree());
    expect(diffs, formatDifferences(diffs)).toEqual([]);
  });
});
