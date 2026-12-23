import { Locator, Page } from '@playwright/test';
import { test, expect, oracle, requirement } from '../../src/fixtures';
import { deleteCourseLater } from '../../src/fixtures/journeys';
import { OutlineBuilderPage } from '../../src/pages/OutlineBuilderPage';
import { CourseBuilderPage } from '../../src/pages/CourseBuilderPage';
import { checkStructure, diffTrees, formatDifferences } from '../../src/oracles/curriculum';
import { GOLDEN_PROMPTS } from '../../src/data/prompts';

/**
 * Journey 9: the AI create flow with the keyboard alone (Tab, Shift+Tab, Enter, Space, typing).
 * Observed tab order: title → description → Build/Rebuild → Start from scratch → Create course.
 * Fails naming the control that could not be reached, or that had no visible focus indicator.
 */
const MAX_TABS = 40;

/**
 * A focus indicator is judged by pixels, not styles: the area around the control (its container three
 * levels up) is captured unfocused and focused, and must differ. Styles alone missed indicators drawn
 * by wrappers or pseudo-elements.
 */
async function tabTo(page: Page, target: Locator, name: string): Promise<void> {
  const area = target.locator('xpath=../../..');
  const isActive = () => target.evaluate((el) => el === document.activeElement);
  const shot = () => area.screenshot({ animations: 'disabled', caret: 'hide' });
  let unfocused: Buffer;
  if (await isActive()) {
    // The title field has focus on load, so step off it and back to compare.
    await page.keyboard.press('Tab');
    unfocused = await shot();
    await page.keyboard.press('Shift+Tab');
  } else {
    unfocused = await shot();
  }
  for (let i = 0; i < MAX_TABS; i++) {
    if (await isActive()) {
      const focused = await shot();
      expect(focused.equals(unfocused), `focus indicator visible on ${name}`).toBe(false);
      return;
    }
    await page.keyboard.press('Tab');
  }
  throw new Error(`Could not reach ${name} with Tab in ${MAX_TABS} presses`);
}

test('CUJ-9 create a course with AI using only the keyboard', {
  tag: ['@live', '@regression', '@cuj-9', '@a11y'],
  annotation: requirement('REQ-KEYBOARD-CREATE'),
}, async ({ page, freshPage, uniqueCourseName, cleanup }) => {
  test.slow(); // real AI generation
  const name = uniqueCourseName('cuj9-keyboard');
  const prompt = GOLDEN_PROMPTS.watercolor;
  const outline = new OutlineBuilderPage(page);
  await outline.open();

  await oracle('keyboard-reachable', async () => {
    await tabTo(page, outline.nameInput, 'Course title');
    await page.keyboard.type(name);
    await tabTo(page, outline.promptInput, 'description');
    await page.keyboard.type(prompt.description);
    await tabTo(page, outline.buildButton, 'Build curriculum');
    await page.keyboard.press('Enter');
  });
  await outline.waitForBuild();
  const preview = await outline.readPreview();
  expect(checkStructure(preview)).toEqual([]);

  await oracle('keyboard-create', async () => {
    await tabTo(page, outline.createButton, 'Create course');
    await page.keyboard.press('Enter');
    await page.waitForURL(/\/manage\/courses\/\d+/, { timeout: 60_000 });
  });
  const courseId = /\/manage\/courses\/(\d+)/.exec(page.url())![1];
  deleteCourseLater(cleanup, courseId);

  await oracle('tree-equals-preview', async () => {
    const reader = new CourseBuilderPage(await freshPage());
    await reader.open(courseId);
    const diffs = diffTrees(preview, await reader.readTree());
    expect(diffs, formatDifferences(diffs)).toEqual([]);
  });
});
