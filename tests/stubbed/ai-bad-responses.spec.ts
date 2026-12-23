import { test, expect, oracle, requirement } from '../../src/fixtures';
import { OutlineBuilderPage } from '../../src/pages/OutlineBuilderPage';
import {
  completedWithOutline, completedWithText, fakeOperations, fixtureOutline, generationInProgress,
  generationStarted, loadGenerationFixture, stubGeneration,
} from '../../src/fixtures/ai-stub';
import { checkStructure } from '../../src/oracles/curriculum';
import { GOLDEN_PROMPTS } from '../../src/data/prompts';

/**
 * What the outline screen does when the AI service misbehaves. Every bad answer is faked inside this browser
 * (src/fixtures/ai-stub.ts), so nothing unusual reaches Thinkific and no real generation runs.
 * Behaviour observed in discovery: the page starts a generation, then asks for its status about once a second.
 */
test.describe('CUJ-16 bad answers from the AI service', {
  tag: ['@stubbed-ai', '@regression', '@cuj-16'],
  annotation: requirement('REQ-AI-ROBUST'),
}, () => {
  for (const status of [429, 503]) {
    test(`HTTP ${status} when starting: an error with Retry, the prompt kept, and no retry storm`, async ({ page, networkWatch }) => {
      networkWatch.expectInjectedFailure('CreatePromptExecution');
      const outline = new OutlineBuilderPage(page);
      await outline.open();
      await outline.fill('e2e-stub-start-error', GOLDEN_PROMPTS.sourdough.description);
      const fake = await fakeOperations(page, {
        CreatePromptExecution: { status, headers: { 'Retry-After': '30' }, json: { errors: [{ message: 'Too many requests' }] } },
      });
      await outline.buildButton.click();

      await oracle('error-with-retry', async () => {
        await expect(outline.generationError).toBeVisible();
        await expect(outline.retryButton).toBeVisible();
        await expect(outline.promptInput).toHaveValue(GOLDEN_PROMPTS.sourdough.description);
      });
      await oracle('no-retry-storm', async () => {
        // Deliberate wait: a client that retries on its own would show it within a few seconds.
        await new Promise((resolve) => setTimeout(resolve, 5_000));
        expect(fake.hits.CreatePromptExecution).toBe(1);
      });
    });
  }

  test('the status check keeps failing: the user is told generation failed', {
    tag: ['@known-issue'],
  }, async ({ page, networkWatch }) => {
    test.fail(true, 'Known product issue, reported privately.');
    test.setTimeout(120_000);
    networkWatch.expectInjectedFailure('PromptExecution');
    const outline = new OutlineBuilderPage(page);
    await outline.open();
    await outline.fill('e2e-stub-poll-error', GOLDEN_PROMPTS.sourdough.description);
    const fake = await fakeOperations(page, {
      CreatePromptExecution: { json: generationStarted() },
      PromptExecution: { status: 500, body: 'Internal Server Error' },
    });
    await outline.buildButton.click();

    await oracle('gives-up-within-a-minute', async () => {
      await expect(outline.generationError).toBeVisible({ timeout: 60_000 });
      await expect(outline.loading).toBeHidden();
    });
    await oracle('polling-stops', async () => {
      const after = fake.hits.PromptExecution ?? 0;
      await new Promise((resolve) => setTimeout(resolve, 5_000));
      expect(fake.hits.PromptExecution ?? 0).toBe(after);
    });
  });

  for (const [label, answer] of [
    ['a malformed outline', completedWithText('{"chapters": [ {"title": "Broken')],
    ['an empty outline', completedWithOutline([])],
  ] as const) {
    test(`${label}: the user is told generation failed`, { tag: ['@known-issue'] }, async ({ page }) => {
      test.fail(true, 'Known product issue, reported privately.');
      const outline = new OutlineBuilderPage(page);
      await outline.open();
      await outline.fill('e2e-stub-bad-outline', GOLDEN_PROMPTS.sourdough.description);
      await fakeOperations(page, { CreatePromptExecution: { json: generationStarted() }, PromptExecution: { json: answer } });
      await outline.buildButton.click();

      await oracle('failure-explained', async () => {
        await expect(outline.generationError).toBeVisible({ timeout: 15_000 });
        await expect(outline.promptInput).toHaveValue(GOLDEN_PROMPTS.sourdough.description);
      });
    });
  }

  test('a 300-chapter outline: the page stays usable and shows all of it', async ({ page }) => {
    const chapters = Array.from({ length: 300 }, (_, i) => ({ title: `Chapter ${i + 1}`, lessons: ['Part A', 'Part B', 'Part C'] }));
    const outline = new OutlineBuilderPage(page);
    await outline.open();
    await outline.fill('e2e-stub-huge', GOLDEN_PROMPTS.sourdough.description);
    await fakeOperations(page, { CreatePromptExecution: { json: generationStarted() }, PromptExecution: { json: completedWithOutline(chapters) } });
    await outline.build();

    await oracle('all-chapters-shown', async () => {
      const preview = await outline.readPreview();
      expect(preview.chapters).toHaveLength(300);
      expect(preview.chapters[299]).toEqual({ title: 'Chapter 300', lessons: [{ title: 'Part A' }, { title: 'Part B' }, { title: 'Part C' }] });
    });
    await oracle('page-responsive', async () => {
      await outline.nameInput.fill('e2e-stub-huge-renamed');
      await expect(outline.nameInput).toHaveValue('e2e-stub-huge-renamed');
      await expect(outline.createButton).toBeEnabled();
    });
  });

  test('code-like text in AI titles is shown as text and never runs', async ({ page }) => {
    const chapters = [{
      title: '<img src=x onerror="window.__e2eMarker=5">Intro',
      lessons: ['<b>Bold</b> lesson', '<script>window.__e2eMarker=6</script>Two'],
    }];
    const outline = new OutlineBuilderPage(page);
    await outline.open();
    await outline.fill('e2e-stub-markup', GOLDEN_PROMPTS.sourdough.description);
    await fakeOperations(page, { CreatePromptExecution: { json: generationStarted() }, PromptExecution: { json: completedWithOutline(chapters) } });
    await outline.build();

    await oracle('shown-literally', async () => {
      const preview = await outline.readPreview();
      expect(preview.chapters[0].title).toBe(chapters[0].title);
      expect(preview.chapters[0].lessons.map((l) => l.title)).toEqual(chapters[0].lessons);
    });
    await oracle('nothing-ran', async () => {
      expect(await page.evaluate(() => (window as unknown as { __e2eMarker?: number }).__e2eMarker ?? null)).toBeNull();
      await expect(outline.previewTree.locator('img, b, script')).toHaveCount(0);
    });
  });

  test('a slow generation (40 s): the page stays usable and the outline arrives', async ({ page }) => {
    test.setTimeout(90_000);
    const startedAt = Date.now();
    const outline = new OutlineBuilderPage(page);
    await outline.open();
    await outline.fill('e2e-stub-slow', GOLDEN_PROMPTS.sourdough.description);
    await fakeOperations(page, {
      CreatePromptExecution: { json: generationStarted() },
      PromptExecution: () => ({ json: Date.now() - startedAt < 40_000 ? generationInProgress() : loadGenerationFixture().promptExecutionCompleted }),
    });
    await outline.buildButton.click();

    await oracle('usable-while-waiting', async () => {
      await expect(outline.loading).toBeVisible();
      await expect(outline.promptInput).toHaveValue(GOLDEN_PROMPTS.sourdough.description);
      await expect(outline.generationError).toBeHidden();
    });
    await oracle('outline-arrives', async () => {
      await outline.waitForBuild();
      expect(checkStructure(await outline.readPreview())).toEqual([]);
      expect(Date.now() - startedAt).toBeGreaterThan(35_000);
    });
  });

  test('course creation fails: an error is shown and the preview is kept for another try', async ({ page, networkWatch }) => {
    networkWatch.expectInjectedFailure('CreateCourse');
    const outline = new OutlineBuilderPage(page);
    await outline.open();
    await outline.fill('e2e-stub-create-error', GOLDEN_PROMPTS.sourdough.description);
    await stubGeneration(page, 'fixture');
    await outline.build();
    const fake = await fakeOperations(page, { CreateCourse: { status: 500, body: 'Internal Server Error' } });
    await outline.createButton.click();

    await oracle('error-shown-and-preview-kept', async () => {
      await expect(outline.generationError).toContainText('creating your course');
      await expect(page).toHaveURL(/\/hub\/courses\/outline/);
      expect(fake.hits.CreateCourse).toBe(1);
      expect(await outline.readPreview()).toEqual(fixtureOutline());
      await expect(outline.createButton).toBeEnabled();
    });
  });
});
