import { expect, Locator, Page } from '@playwright/test';
import { CurriculumTree } from '../oracles/curriculum';

/**
 * The public course page at /courses/<slug>, as a visitor sees it (docs/DISCOVERY.md, "Publishing").
 * Chapters are buttons that expand to show their lessons; long curricula are cut off behind "Show more".
 */
export class CourseLandingPage {
  readonly title: Locator;
  readonly curriculum: Locator;

  constructor(private readonly page: Page) {
    this.title = page.getByRole('region', { name: 'Banner' }).getByRole('heading', { level: 1 });
    this.curriculum = page.getByRole('region', { name: 'Course curriculum' });
  }

  /** A chapter's heading in the public curriculum. */
  chapterHeading(title: string): Locator {
    return this.curriculum.getByRole('heading', { name: title, exact: true });
  }

  async open(path: string): Promise<void> {
    const response = await this.page.goto(path);
    expect(response?.status(), `status of ${path}`).toBeLessThan(400);
    await expect(this.curriculum).toBeVisible();
  }

  /** Expands everything and reads chapters and lessons in order. */
  async readCurriculum(): Promise<CurriculumTree> {
    const showMore = this.curriculum.getByRole('button', { name: 'Show more' });
    while (await showMore.isVisible()) await showMore.click();
    const chapters = this.curriculum.getByRole('list').first().locator(':scope > li');
    const tree: CurriculumTree = { chapters: [] };
    for (let i = 0; i < await chapters.count(); i++) {
      const item = chapters.nth(i);
      const toggle = item.getByRole('button').first();
      if ((await toggle.getAttribute('aria-expanded')) !== 'true') await toggle.click();
      await expect(toggle).toHaveAttribute('aria-expanded', 'true');
      const title = (await item.getByRole('heading', { level: 3 }).innerText()).trim();
      const lessons = (await item.getByRole('list').locator(':scope > li').allInnerTexts()).map((t) => ({ title: t.trim() }));
      tree.chapters.push({ title, lessons });
    }
    return tree;
  }

  /** The "N lessons" line under "About this course". */
  async lessonCount(): Promise<number> {
    const text = await this.curriculum.innerText();
    const match = /^\s*(\d+) lessons?\s*$/m.exec(text);
    if (!match) throw new Error('No "N lessons" line on the course page');
    return Number(match[1]);
  }
}
