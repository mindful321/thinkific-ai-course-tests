import { Page, TestInfo } from '@playwright/test';
import { OutlineBuilderPage } from '../pages/OutlineBuilderPage';
import { CourseBuilderPage } from '../pages/CourseBuilderPage';
import { CurriculumTree, lexicalRelevance } from '../oracles/curriculum';
import { GoldenPrompt } from '../data/prompts';

/** Registers UI deletion of a course; the cleanup fixture runs it after the test in a fresh context. */
export function deleteCourseLater(
  cleanup: (label: string, run: (page: Page) => Promise<void>) => void,
  courseId: string,
): { markDeleted: () => void } {
  let deleted = false;
  cleanup(`delete course ${courseId}`, async (page) => {
    if (deleted) return; // the test deleted it itself
    const builder = new CourseBuilderPage(page);
    await builder.open(courseId);
    await builder.deleteCourse();
  });
  return { markDeleted: () => { deleted = true; } };
}

/** Report-only: records whether prompt keywords appear in the outline. Never fails a test. */
export function reportRelevance(testInfo: TestInfo, tree: CurriculumTree, prompt: GoldenPrompt): void {
  const r = lexicalRelevance(tree, prompt.keywords);
  testInfo.annotations.push({
    type: 'ai-relevance',
    description: `${prompt.id}: ${r.relevant ? 'relevant' : 'NOT relevant'} (matched ${r.matched.join(', ') || 'none'})`,
  });
}

/** Builds an outline from a golden prompt and creates the course. Returns the preview and the id. */
export async function createAiCourse(
  page: Page,
  name: string,
  prompt: GoldenPrompt,
  cleanup: (label: string, run: (page: Page) => Promise<void>) => void,
): Promise<{ courseId: string; preview: CurriculumTree }> {
  const outline = new OutlineBuilderPage(page);
  await outline.open();
  await outline.fill(name, prompt.description);
  await outline.build();
  const preview = await outline.readPreview();
  const courseId = await outline.create();
  deleteCourseLater(cleanup, courseId);
  return { courseId, preview };
}

/**
 * "Start from scratch" with a typed title. The test then makes sure the course carries its own e2e- name
 * (renaming it in Settings if needed), because the janitor finds only e2e- courses.
 */
export async function createScratchCourse(
  page: Page,
  name: string,
  cleanup: (label: string, run: (page: Page) => Promise<void>) => void,
): Promise<{ courseId: string; nameAsCreated: string; markDeleted: () => void }> {
  const outline = new OutlineBuilderPage(page);
  await outline.open();
  await outline.nameInput.fill(name);
  await outline.startFromScratchButton.click();
  // If creation fails, the page shows an error and stays put. Fail fast with that message instead of a URL timeout.
  const outcome = await Promise.race([
    page.waitForURL(/\/manage\/courses\/\d+/, { timeout: 60_000 }).then(() => 'created' as const),
    outline.generationError.waitFor({ timeout: 60_000 }).then(() => 'error' as const),
  ]);
  if (outcome === 'error') throw new Error(`Start from scratch failed: ${await outline.generationError.innerText()}`);
  const courseId = /\/manage\/courses\/(\d+)/.exec(page.url())![1];
  const { markDeleted } = deleteCourseLater(cleanup, courseId);
  const builder = new CourseBuilderPage(page);
  await builder.waitForCurriculum();
  const nameAsCreated = await builder.courseName();
  if (nameAsCreated !== name) await builder.setCourseName(name);
  return { courseId, nameAsCreated, markDeleted };
}
