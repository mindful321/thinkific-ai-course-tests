import { test, expect, oracle, requirement } from '../../src/fixtures';
import { OutlineBuilderPage } from '../../src/pages/OutlineBuilderPage';
import { checkStructure } from '../../src/oracles/curriculum';

/**
 * The description box has no length limit or counter (observed). This checks that a very long description,
 * 20,000 characters, still gives a well-formed outline instead of an error or a broken preview.
 * One real model call; no course is created.
 */
const LENGTH = 20_000;

test('a 20,000-character description still builds a well-formed outline', {
  tag: ['@live', '@regression', '@boundary'],
  annotation: requirement('REQ-DESCRIPTION-BOUNDARY'),
}, async ({ page, uniqueCourseName }) => {
  test.slow(); // real AI generation
  const unit = 'A beginner course on sourdough bread: starter care, feeding schedules, hydration, shaping, proofing and baking. ';
  const description = unit.repeat(Math.ceil(LENGTH / unit.length)).slice(0, LENGTH);
  const outline = new OutlineBuilderPage(page);
  await outline.open();
  await outline.fill(uniqueCourseName('long-description'), description);

  await oracle('long-description-accepted', async () => {
    // fill() works like a paste here only because the box has no maxlength; this guards that assumption.
    await expect(outline.promptInput).not.toHaveAttribute('maxlength', /.*/);
    await expect(outline.promptInput).toHaveValue(description);
  });
  await outline.build();
  await oracle('structure-invariants', async () => {
    await expect(outline.generationError).toBeHidden();
    expect(checkStructure(await outline.readPreview())).toEqual([]);
  });
});
