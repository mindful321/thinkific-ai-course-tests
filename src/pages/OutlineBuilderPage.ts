import { expect, Locator, Page } from '@playwright/test';
import { CurriculumTree } from '../oracles/curriculum';

/** Generation took 8 to 20 s in discovery; the help centre says it can take minutes. */
export const GENERATION_TIMEOUT = 180_000;

/**
 * The AI outline screen at /hub/courses/outline (docs/DISCOVERY.md, "Feature").
 * Nothing is created here until "Create course" is clicked.
 */
export class OutlineBuilderPage {
  readonly nameInput: Locator;
  readonly promptInput: Locator;
  readonly buildButton: Locator;
  readonly createButton: Locator;
  readonly startFromScratchButton: Locator;
  readonly previewTree: Locator;
  readonly loading: Locator;
  readonly generationError: Locator;
  readonly retryButton: Locator;
  readonly titleRequired: Locator;
  readonly descriptionRequired: Locator;

  constructor(private readonly page: Page) {
    this.nameInput = page.getByTestId('ai-outline-name-input');
    this.promptInput = page.getByTestId('ai-outline-prompt-input');
    this.buildButton = page.getByTestId('ai-outline-build-curriculum-button');
    this.createButton = page.getByTestId('ai-outline-create-button');
    this.startFromScratchButton = page.getByTestId('ai-outline-start-from-scratch');
    this.previewTree = page.getByTestId('ai-outline-preview-tree');
    this.loading = page.getByTestId('ai-outline-loading');
    this.generationError = page.getByRole('group', { name: 'Error' });
    this.retryButton = page.getByRole('button', { name: 'Retry' });
    this.titleRequired = page.getByRole('alert').filter({ hasText: 'Course title is required.' });
    this.descriptionRequired = page.getByRole('alert').filter({ hasText: 'Curriculum description is required.' });
  }

  async open(): Promise<void> {
    await this.page.goto('/hub/courses/outline');
    await expect(this.nameInput).toBeVisible();
    // Visible is not the same as ready: wait until the page has finished setting the form up.
    await expect.poll(
      () => this.nameInput.evaluate((el) => Object.keys(el).some((key) => key.startsWith('__reactProps$'))),
      { message: 'outline form is ready for input', timeout: 30_000 },
    ).toBe(true);
  }

  /**
   * fill() acts like a paste but skips a box's maxlength. Neither box has one (docs/DISCOVERY.md); if that
   * changes, fail loudly here rather than enter text no person could.
   */
  async fill(name: string, prompt: string): Promise<void> {
    for (const [box, text] of [[this.nameInput, name], [this.promptInput, prompt]] as const) {
      const max = Number((await box.getAttribute('maxlength')) ?? Infinity);
      if (text.length > max) throw new Error(`Text of ${text.length} characters exceeds the box's maxlength ${max}; type it instead`);
      await box.fill(text);
    }
  }

  /** Clicks Build (or Rebuild) and waits until a complete preview is shown. */
  async build(): Promise<void> {
    await this.buildButton.click();
    await this.waitForBuild();
  }

  /** Waits for a build started by any means (click, Enter, Space) to finish. */
  async waitForBuild(): Promise<void> {
    await expect(this.buildButton).toHaveText('Rebuild curriculum', { timeout: GENERATION_TIMEOUT });
    await expect(this.loading).toBeHidden();
    await expect(this.previewTree).toBeVisible();
  }

  /** Reads the preview as an ordered tree, chapters in order and lessons under the chapter before them. */
  async readPreview(): Promise<CurriculumTree> {
    return this.previewTree.evaluate((root) => {
      const tree: { chapters: { title: string; lessons: { title: string }[] }[] } = { chapters: [] };
      const nodes = root.querySelectorAll('[data-qa="ai-outline-preview-chapter"], [data-qa="ai-outline-preview-lesson"]');
      for (const node of Array.from(nodes)) {
        const el = node as HTMLElement;
        if (el.dataset.qa === 'ai-outline-preview-chapter') {
          // The chapter element may contain its lessons; its title is the first line of text.
          const title = (el.innerText.split('\n').find((l) => l.trim()) ?? '').trim();
          tree.chapters.push({ title, lessons: [] });
        } else {
          tree.chapters.at(-1)?.lessons.push({ title: el.innerText.trim() });
        }
      }
      return tree;
    });
  }

  /** Clicks "Create course" and returns the new course id from the builder URL. */
  async create(): Promise<string> {
    await this.createButton.click();
    await this.page.waitForURL(/\/manage\/courses\/\d+/, { timeout: 60_000 });
    const id = /\/manage\/courses\/(\d+)/.exec(this.page.url())?.[1];
    if (!id) throw new Error(`No course id in ${this.page.url()}`);
    return id;
  }
}
