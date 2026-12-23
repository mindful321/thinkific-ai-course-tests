import { test, expect } from '../../src/fixtures';
import { scanAccessibility } from '../../src/fixtures/a11y';
import { stubGeneration } from '../../src/fixtures/ai-stub';
import { createScratchCourse } from '../../src/fixtures/journeys';
import { OutlineBuilderPage } from '../../src/pages/OutlineBuilderPage';
import { CourseBuilderPage } from '../../src/pages/CourseBuilderPage';

/**
 * Three axe scans, report only. The outline preview comes from the recorded fixture, so no model call;
 * the builder state uses a blank course. Results are attached to the report and never fail CI.
 */
test.describe.configure({ lock: 'scratch-course', timeout: 180_000 });

test('accessibility scan: outline screen, outline preview, course builder', {
  tag: ['@stubbed-ai', '@a11y'],
}, async ({ page, uniqueCourseName, cleanup }, testInfo) => {
  const outline = new OutlineBuilderPage(page);
  await outline.open();
  await scanAccessibility(page, testInfo, 'outline-empty');

  const stub = await stubGeneration(page, 'fixture');
  await outline.fill(uniqueCourseName('a11y'), 'A beginner course on sourdough bread.');
  await outline.build();
  expect(stub.hits.create, 'preview came from the fixture').toBeGreaterThan(0);
  await scanAccessibility(page, testInfo, 'outline-preview');
  await stub.remove();

  await createScratchCourse(page, uniqueCourseName('a11y-builder'), cleanup);
  const builder = new CourseBuilderPage(page);
  await builder.waitForCurriculum();
  // The builder lives in an iframe; axe scans frames it can reach from the top page.
  await scanAccessibility(page, testInfo, 'course-builder');
});
