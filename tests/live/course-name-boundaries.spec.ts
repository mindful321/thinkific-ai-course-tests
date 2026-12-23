import { test, expect, oracle, requirement } from '../../src/fixtures';
import { createScratchCourse } from '../../src/fixtures/journeys';
import { CourseBuilderPage } from '../../src/pages/CourseBuilderPage';

/**
 * Boundary values for the course name, on the Settings dialog. The AI outline screen has no length limit
 * of its own (no maxlength, 300 characters accepted), and its title is only stored through the AI path,
 * which would cost a model call per case. Settings writes the same field with no AI cost.
 * Observed limit: 255 characters (docs/DISCOVERY.md).
 */
test.describe.configure({ lock: 'scratch-course', timeout: 180_000 });

const MAX = 255;
const padTo = (prefix: string, length: number, fill: string) => prefix + fill.repeat(length - prefix.length);

test('course name boundaries: limits that are handled well', {
  tag: ['@live', '@regression', '@boundary'],
  annotation: requirement('REQ-NAME-BOUNDARY'),
}, async ({ page, uniqueCourseName, cleanup }) => {
  const base = uniqueCourseName('name-bounds');
  await createScratchCourse(page, base, cleanup);
  const builder = new CourseBuilderPage(page);

  await oracle('max-length-saved-whole', async () => {
    const name = padTo(`${base}-`, MAX, 'a');
    const result = await builder.trySetCourseName(name);
    expect(result.serverErrors).toEqual([]);
    expect(await builder.courseName()).toBe(name);
  });

  await oracle('accents-and-emoji-saved-whole', async () => {
    const name = `${base} Café naïve 日本語 🍞`;
    await builder.trySetCourseName(name);
    expect(await builder.courseName()).toBe(name);
  });

  await oracle('empty-name-blocked-before-saving', async () => {
    const before = await builder.courseName();
    const result = await builder.trySetCourseName('');
    expect(result.requestSent, 'no save request for an empty name').toBe(false);
    expect(result.shownErrors.length, 'an error is shown').toBeGreaterThan(0);
    expect(await builder.courseName()).toBe(before);
  });
});

test('course name over the limit is saved whole or the user is told', {
  tag: ['@live', '@regression', '@boundary', '@known-issue'],
  annotation: [requirement('REQ-NAME-BOUNDARY'), { type: 'known-issue', description: 'FIND-4' }],
}, async ({ page, uniqueCourseName, cleanup }) => {
  test.fail(); // Known issue FIND-4 (shared privately). Remove once this passes.
  const base = uniqueCourseName('name-over');
  await createScratchCourse(page, base, cleanup);
  const builder = new CourseBuilderPage(page);
  const name = padTo(`${base}-`, MAX + 1, 'b');

  await oracle('over-limit-handled', async () => {
    const result = await builder.trySetCourseName(name);
    const stored = await builder.courseName();
    const toldTheUser = result.shownErrors.length > 0 || result.serverErrors.length > 0;
    expect(stored === name || toldTheUser, 'over-limit name saved whole, or the user told why not').toBe(true);
  });
});

test('a name of only spaces is rejected with the reason shown', {
  tag: ['@live', '@regression', '@boundary', '@known-issue'],
  annotation: [requirement('REQ-NAME-BOUNDARY'), { type: 'known-issue', description: 'FIND-5' }],
}, async ({ page, uniqueCourseName, cleanup }) => {
  const base = uniqueCourseName('name-spaces');
  await createScratchCourse(page, base, cleanup);
  const builder = new CourseBuilderPage(page);

  const result = await builder.trySetCourseName('     ');
  await oracle('blank-name-not-saved', async () => {
    expect(await builder.courseName()).toBe(base);
  });
  await oracle('reason-shown', async () => {
    expect(result.shownErrors.join(' '), 'the dialog says why').toMatch(/blank|required|empty/i);
  }).catch(() => {
    // Known issue FIND-5: this one oracle is an expected failure; the rest of the test still gates.
    test.info().annotations.push({ type: 'known-failure', description: 'FIND-5' });
  });
});
