import { test, expect, oracle, requirement } from '../../src/fixtures';
import { stubGeneration, fixtureOutline } from '../../src/fixtures/ai-stub';
import { OutlineBuilderPage } from '../../src/pages/OutlineBuilderPage';
import { CoursesListPage } from '../../src/pages/CoursesListPage';
import { diffTrees, formatDifferences } from '../../src/oracles/curriculum';
import { GOLDEN_PROMPTS } from '../../src/data/prompts';

test('CUJ-5 AI failure: error shown, prompt kept, nothing created, retry works', {
  tag: ['@stubbed-ai', '@regression', '@cuj-5'],
  annotation: requirement('REQ-AI-FAILURE'),
}, async ({ page, freshPage, uniqueCourseName, networkWatch }, testInfo) => {
  const name = uniqueCourseName('cuj5-failure');
  const outline = new OutlineBuilderPage(page);
  networkWatch.expectInjectedFailure('CreatePromptExecution');
  const failing = await stubGeneration(page, 'fail');
  testInfo.annotations.push({ type: 'fixture-recorded-at', description: failing.recordedAt });

  await outline.open();
  await outline.fill(name, GOLDEN_PROMPTS.sourdough.description);
  await outline.buildButton.click();

  await oracle('error-visible', async () => {
    await expect(outline.generationError).toContainText("We couldn't generate an outline");
    await expect(outline.retryButton).toBeVisible();
    expect(failing.hits.create, 'stub activated').toBeGreaterThan(0);
  });
  await oracle('prompt-preserved', async () => {
    await expect(outline.nameInput).toHaveValue(name);
    await expect(outline.promptInput).toHaveValue(GOLDEN_PROMPTS.sourdough.description);
  });
  await oracle('no-course-after-failure', async () => {
    const list = new CoursesListPage(await freshPage());
    await list.open();
    expect(await list.courseNames()).not.toContain(name);
  });

  // "Retry succeeds once the fault is gone": answer from the recording instead of the real model.
  await failing.remove();
  const recorded = await stubGeneration(page, 'fixture');
  await outline.retryButton.click();
  await expect(outline.previewTree).toBeVisible({ timeout: 60_000 });

  await oracle('retry-shows-outline', async () => {
    expect(recorded.hits.create, 'retry went through the recorded fixture').toBeGreaterThan(0);
    const diffs = diffTrees(fixtureOutline(), await outline.readPreview());
    expect(diffs, formatDifferences(diffs)).toEqual([]);
  });
});
