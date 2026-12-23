import { test, expect, oracle, requirement } from '../../src/fixtures';
import { OutlineBuilderPage } from '../../src/pages/OutlineBuilderPage';
import { CoursesListPage } from '../../src/pages/CoursesListPage';
import { checkStructure, diffTrees } from '../../src/oracles/curriculum';
import { GOLDEN_PROMPTS } from '../../src/data/prompts';
import { reportRelevance } from '../../src/fixtures/journeys';

test('CUJ-3 rebuild before creating: the preview is replaced and no course exists yet', {
  tag: ['@live', '@smoke', '@regression', '@cuj-3'],
  annotation: requirement('REQ-REGENERATE'),
}, async ({ page, freshPage, uniqueCourseName }, testInfo) => {
  test.slow();
  const name = uniqueCourseName('cuj3-rebuild');
  const outline = new OutlineBuilderPage(page);

  await outline.open();
  await outline.fill(name, GOLDEN_PROMPTS.houseplants.description);
  await outline.build();
  const first = await outline.readPreview();

  const noCourseYet = async () => {
    const list = new CoursesListPage(await freshPage());
    await list.open();
    expect(await list.courseNames()).not.toContain(name);
  };
  await oracle('no-course-before-create', noCourseYet);

  await outline.promptInput.fill(GOLDEN_PROMPTS.succulents.description);
  await outline.build();
  const second = await outline.readPreview();
  reportRelevance(testInfo, second, GOLDEN_PROMPTS.succulents);

  await oracle('regenerate-replaces-preview', async () => {
    expect(diffTrees(first, second).length, 'rebuilt outline differs from the first one').toBeGreaterThan(0);
    expect(checkStructure(second)).toEqual([]);
    await expect(outline.promptInput).toHaveValue(GOLDEN_PROMPTS.succulents.description);
  });

  await oracle('no-course-after-rebuild', noCourseYet);
});
