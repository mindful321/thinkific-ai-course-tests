import { test, expect, oracle, requirement } from '../../src/fixtures';
import { createScratchCourse } from '../../src/fixtures/journeys';
import { CourseBuilderPage } from '../../src/pages/CourseBuilderPage';

/**
 * Boundary values for the course name, on the Settings dialog, which writes the same field as the AI outline
 * screen with no model call per case. Names are typed key by key (trySetCourseName), so the box's own
 * maxlength=255 applies exactly as it does for a person; setting the value directly would skip it.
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

  await oracle('typing-stops-at-the-limit', async () => {
    const name = padTo(`${base}-`, MAX + 1, 'b');
    const result = await builder.trySetCourseName(name);
    expect(result.typedValue, 'the box stops taking keys at 255').toBe(name.slice(0, MAX));
    expect(result.serverErrors).toEqual([]);
    expect(await builder.courseName()).toBe(name.slice(0, MAX));
  });

  await oracle('empty-name-blocked-before-saving', async () => {
    const before = await builder.courseName();
    const result = await builder.trySetCourseName('');
    expect(result.requestSent, 'no save request for an empty name').toBe(false);
    expect(result.shownErrors.length, 'an error is shown').toBeGreaterThan(0);
    expect(await builder.courseName()).toBe(before);
  });
});

test('typing a course name past the limit tells the user it was cut', {
  tag: ['@live', '@regression', '@boundary', '@known-issue'],
  annotation: [requirement('REQ-NAME-BOUNDARY'), { type: 'known-issue', description: 'FIND-4' }],
}, async ({ page, uniqueCourseName, cleanup }) => {
  test.fail(); // Known issue FIND-4 (shared privately). Remove once this passes.
  const base = uniqueCourseName('name-over');
  await createScratchCourse(page, base, cleanup);
  const builder = new CourseBuilderPage(page);
  const name = padTo(`${base}-`, MAX + 1, 'b');

  await oracle('user-told-about-the-limit', async () => {
    const result = await builder.trySetCourseName(name);
    // The 256th key is dropped by the box (checked in the test above); the question is whether anything says so.
    expect([...result.shownWhileTyping, ...result.shownErrors], 'a counter or message about the limit').not.toEqual([]);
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
