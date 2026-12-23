import { test, expect, oracle, requirement } from '../../src/fixtures';
import { createAiCourse, reportRelevance } from '../../src/fixtures/journeys';
import { CourseBuilderPage } from '../../src/pages/CourseBuilderPage';
import { checkStructure, diffTrees, formatDifferences } from '../../src/oracles/curriculum';
import { GOLDEN_PROMPTS } from '../../src/data/prompts';

test('CUJ-1 create a course with AI: the saved curriculum equals the preview', {
  tag: ['@live', '@smoke', '@regression', '@cuj-1', '@cross-browser', '@phone'],
  annotation: requirement('REQ-CREATE-AI'),
}, async ({ page, freshPage, uniqueCourseName, cleanup }, testInfo) => {
  test.slow(); // real AI generation
  const prompt = GOLDEN_PROMPTS.sourdough;
  const name = uniqueCourseName('cuj1-create');

  const { courseId, preview } = await test.step('build an outline and create the course', () =>
    createAiCourse(page, name, prompt, cleanup));

  reportRelevance(testInfo, preview, prompt);

  await oracle('structure-invariants', async () => {
    expect(checkStructure(preview), 'generated outline is well formed').toEqual([]);
  });

  await oracle('tree-equals-preview', async () => {
    const builder = new CourseBuilderPage(page);
    await builder.waitForCurriculum();
    const diffs = diffTrees(preview, await builder.readTree());
    expect(diffs, formatDifferences(diffs)).toEqual([]);
  });

  await oracle('persisted-after-reload', async () => {
    // A new browser context shares no client state, so this reads only what the server saved.
    const builder = new CourseBuilderPage(await freshPage());
    await builder.open(courseId);
    const diffs = diffTrees(preview, await builder.readTree());
    expect(diffs, formatDifferences(diffs)).toEqual([]);
    expect(await builder.courseName()).toBe(name);
  });
});
