import { Page } from '@playwright/test';
import { test, expect, oracle, requirement } from '../../src/fixtures';
import { OutlineBuilderPage } from '../../src/pages/OutlineBuilderPage';
import { CourseBuilderPage } from '../../src/pages/CourseBuilderPage';
import { CoursesListPage } from '../../src/pages/CoursesListPage';
import { deleteCourseLater } from '../../src/fixtures/journeys';
import { GOLDEN_PROMPTS } from '../../src/data/prompts';

/**
 * Text that looks like code must be shown as text and never run. The markers only set a flag in the
 * test's own browser (window.__e2eMarker) and point at no outside address. Run only on the test school.
 */
const TITLE_MARKUP = '<img src=x onerror="window.__e2eMarker=1">';
const DESCRIPTION_MARKUP = '<script>window.__e2eMarker=2</script> "><svg onload="window.__e2eMarker=3">';
const LESSON_MARKUP = '<b>bold</b><img src=x onerror="window.__e2eMarker=4">';

/** The two safe outcomes: the text kept as typed, or the markup removed (observed for the course title). */
function safeForms(typed: string): string[] {
  return [typed, typed.replace(/<[^>]*>/g, '').trim()];
}

/** True if any marker ran in the page or its course-builder iframe. */
async function markerRan(page: Page): Promise<boolean> {
  for (const frame of page.frames()) {
    const ran = await frame.evaluate(() => (window as unknown as { __e2eMarker?: number }).__e2eMarker !== undefined).catch(() => false);
    if (ran) return true;
  }
  return false;
}

test('CUJ-15 code-like text in the title, description and a lesson is shown as plain text and never runs', {
  tag: ['@live', '@regression', '@cuj-15'],
  annotation: requirement('REQ-TEXT-SAFE'),
}, async ({ page, freshPage, uniqueCourseName, cleanup }, testInfo) => {
  test.slow(); // one real generation
  const dialogs: string[] = [];
  page.on('dialog', async (d) => { dialogs.push(d.message()); await d.dismiss(); });
  const name = `${uniqueCourseName('cuj15-markup')} ${TITLE_MARKUP}`;
  const outline = new OutlineBuilderPage(page);
  await outline.open();
  await outline.fill(name, `${GOLDEN_PROMPTS.houseplants.description} ${DESCRIPTION_MARKUP}`);
  await outline.build();

  await oracle('preview-does-not-run-markup', async () => {
    expect(await markerRan(page)).toBe(false);
  });

  const courseId = await outline.create();
  deleteCourseLater(cleanup, courseId);
  const builder = new CourseBuilderPage(page);
  await builder.waitForCurriculum();
  const firstLesson = (await builder.readTree()).chapters[0].lessons[0].title;

  await test.step('rename a lesson to code-like text', () => builder.renameLesson(firstLesson, LESSON_MARKUP));

  await oracle('builder-shows-text-literally', async () => {
    const readerPage = await freshPage();
    const reader = new CourseBuilderPage(readerPage);
    await reader.open(courseId);
    const savedName = await reader.courseName();
    const savedLesson = (await reader.readTree()).chapters[0].lessons[0].title;
    expect(safeForms(name)).toContain(savedName.trim());
    expect(safeForms(LESSON_MARKUP)).toContain(savedLesson.trim());
    testInfo.annotations.push({
      type: 'observation',
      description: `title ${savedName === name ? 'kept as typed' : 'markup removed'}; lesson ${savedLesson === LESSON_MARKUP ? 'kept as typed' : 'markup removed'}`,
    });
    expect(await markerRan(readerPage)).toBe(false);
  });

  await oracle('course-list-shows-title-literally', async () => {
    const listPage = await freshPage();
    const list = new CoursesListPage(listPage);
    await list.open();
    const names = (await list.courseNames()).map((n) => n.trim());
    expect(names.some((n) => safeForms(name).includes(n))).toBe(true);
    expect(await markerRan(listPage)).toBe(false);
  });

  await oracle('nothing-ran', async () => {
    expect(await markerRan(page)).toBe(false);
    expect(dialogs, 'browser dialogs opened').toEqual([]);
    // No element was created from the markup (an <img src=x> would be one).
    for (const frame of page.frames()) {
      expect(await frame.locator('img[src="x"], svg[onload]').count().catch(() => 0)).toBe(0);
    }
  });
});
