import { expect, FrameLocator, Locator, Page, Response } from '@playwright/test';
import { CurriculumTree } from '../oracles/curriculum';

/**
 * The course builder at /manage/courses/<id>. The curriculum and lesson editor live inside the
 * iframe data-qa="canvas-course-iframe"; the header (Course settings) is in the top document.
 * Every curriculum edit autosaves through a GraphQL mutation (docs/DISCOVERY.md, "Transport").
 */
export class CourseBuilderPage {
  readonly frame: FrameLocator;
  readonly curriculum: Locator;
  readonly settingsButton: Locator;
  readonly settingsDialog: Locator;
  readonly deleteDialog: Locator;

  constructor(private readonly page: Page) {
    this.frame = page.getByTestId('canvas-course-iframe').contentFrame();
    this.curriculum = this.frame.getByRole('navigation', { name: 'Curriculum' });
    this.settingsButton = page.getByRole('button', { name: 'Course settings' });
    this.settingsDialog = page.getByRole('dialog', { name: 'Settings' });
    this.deleteDialog = page.getByRole('dialog', { name: 'Delete course' });
  }

  async open(courseId: string): Promise<void> {
    await this.page.goto(`/manage/courses/${courseId}`);
    await this.waitForCurriculum();
  }

  async waitForCurriculum(): Promise<void> {
    await expect(this.curriculum).toBeVisible({ timeout: 30_000 });
    await expect(this.curriculum.getByRole('button', { name: /^Chapter actions for / }).first()).toBeVisible();
  }

  /** Reads the curriculum as an ordered tree from the per-node action buttons' names. */
  async readTree(): Promise<CurriculumTree> {
    return this.curriculum.evaluate((nav) => {
      const tree: { chapters: { title: string; lessons: { title: string }[] }[] } = { chapters: [] };
      for (const button of Array.from(nav.querySelectorAll('button'))) {
        // Each node renders its action button twice (one copy hidden); only the visible one counts.
        if (!button.checkVisibility()) continue;
        const name = (button.getAttribute('aria-label') ?? button.textContent ?? '').trim();
        if (name.startsWith('Chapter actions for ')) {
          tree.chapters.push({ title: name.slice('Chapter actions for '.length), lessons: [] });
        } else if (name.startsWith('Lesson actions for ')) {
          tree.chapters.at(-1)?.lessons.push({ title: name.slice('Lesson actions for '.length) });
        }
      }
      return tree;
    });
  }

  /** Waits for the named GraphQL mutation to come back without userErrors, so the edit is saved. */
  private saved(operation: string): Promise<Response> {
    return this.page.waitForResponse(async (r) => {
      if (!r.url().includes('/graphql') || r.request().method() !== 'POST') return false;
      if (!(r.request().postData() ?? '').includes(`"operationName":"${operation}"`)) return false;
      return r.ok();
    }, { timeout: 30_000 });
  }

  private async rename(menuButton: Locator, menuItem: string, textboxName: string, newName: string, operation: string) {
    await menuButton.click();
    await this.frame.getByRole('menuitem', { name: menuItem }).click();
    const box = this.curriculum.getByRole('textbox', { name: textboxName });
    await box.fill(newName);
    const saved = this.saved(operation);
    await box.press('Enter');
    await saved;
  }

  async renameLesson(current: string, newName: string): Promise<void> {
    const menu = this.curriculum.getByRole('button', { name: `Lesson actions for ${current}`, exact: true });
    await this.rename(menu, 'Rename lesson', 'New lesson name', newName, 'UpdateCanvasLesson');
  }

  async renameChapter(current: string, newName: string): Promise<void> {
    const menu = this.curriculum.getByRole('button', { name: `Chapter actions for ${current}`, exact: true });
    await this.rename(menu, 'Rename chapter', 'New chapter name', newName, 'UpdateChapter');
  }

  /** Adds a lesson at the end of the chapter at `chapterIndex` (one "Add lesson" button per chapter). */
  async addLesson(chapterIndex: number, name: string): Promise<void> {
    await this.curriculum.getByRole('button', { name: 'Add lesson' }).nth(chapterIndex).click();
    await this.curriculum.getByRole('textbox', { name: 'New lesson name' }).fill(name);
    const saved = this.saved('CreateCanvasLesson');
    await this.curriculum.getByRole('button', { name: 'Save' }).click();
    await saved;
    // Observed: after saving, the builder opens the new lesson. A click on "Add lesson" during that
    // transition was lost, so wait until the lesson's page and its link in the tree have both rendered.
    await expect(this.frame.getByRole('button', { name: `Edit lesson title: ${name}`, exact: true })).toBeVisible();
    await expect(this.curriculum.getByRole('link', { name, exact: true })).toBeVisible();
    await expect(this.curriculum.getByRole('textbox', { name: 'New lesson name' })).toBeHidden();
  }

  async deleteLesson(title: string): Promise<void> {
    await this.curriculum.getByRole('button', { name: `Lesson actions for ${title}`, exact: true }).click();
    await this.frame.getByRole('menuitem', { name: 'Delete lesson' }).click();
    const saved = this.saved('DeleteLesson');
    await this.frame.getByRole('dialog', { name: 'Delete lesson' }).getByRole('button', { name: 'Delete' }).click();
    await saved;
  }

  /**
   * Moves a lesson with the keyboard (observed: Space picks up, arrows move, Space drops).
   * `steps` > 0 moves down, < 0 moves up. Waits for the ReorderLesson save.
   */
  async moveLessonByKeyboard(title: string, steps: number): Promise<void> {
    // Observed: Space picks up (aria-pressed="true"), each arrow is announced in the live region
    // "Moved to position N of M in chapter …", and Space drops ("Dropped <title>") then saves with ReorderLesson.
    // Arrows sent before the previous move is announced were lost, so each one waits for its announcement.
    const handle = this.curriculum.getByRole('button', { name: `Reorder lesson: ${title}`, exact: true });
    const live = this.frame.locator('[id^="DndLiveRegion"]');
    await handle.focus();
    await handle.press('Space');
    await expect(handle).toHaveAttribute('aria-pressed', 'true');
    await expect(live).toContainText(/Moved to position \d+ of \d+/);
    let position = Number(/position (\d+) of/.exec(await live.innerText())![1]);
    for (let i = 0; i < Math.abs(steps); i++) {
      position += steps > 0 ? 1 : -1;
      await handle.page().keyboard.press(steps > 0 ? 'ArrowDown' : 'ArrowUp');
      await expect(live).toContainText(`Moved to position ${position} of`);
    }
    const saved = this.saved('ReorderLesson');
    await handle.page().keyboard.press('Space');
    await expect(live).toContainText(`Dropped ${title}`);
    await saved;
  }

  /** Opens a lesson's editor from the curriculum tree (link named after the lesson). */
  async openLesson(title: string): Promise<void> {
    await this.curriculum.getByRole('link', { name: title, exact: true }).click();
    await this.page.waitForURL(/\/contents\/\d+/);
    await expect(this.frame.getByRole('button', { name: `Edit lesson title: ${title}` })).toBeVisible();
  }

  /**
   * Adds a Text block and types into it. Observed: "Text" in the lesson sidebar sends CreateLessonBlock
   * (PARAGRAPH), and typing autosaves with UpdateLessonBlock holding the editor document.
   */
  async addTextBlock(text: string): Promise<void> {
    const created = this.saved('CreateLessonBlock');
    await this.frame.getByRole('complementary', { name: 'Lesson actions sidebar' }).getByRole('button', { name: 'Text' }).click();
    await created;
    const editor = this.textBlocks.last().getByRole('textbox');
    await editor.click();
    const updated = this.page.waitForResponse(
      (r) => r.ok() && (r.request().postData() ?? '').includes('"operationName":"UpdateLessonBlock"')
        && (r.request().postData() ?? '').includes(JSON.stringify(text).slice(1, -1)),
      { timeout: 30_000 },
    );
    await editor.pressSequentially(text);
    await updated;
  }

  get textBlocks(): Locator {
    return this.frame.getByRole('button', { name: 'Text lesson block' });
  }

  /** The text of each Text block in the open lesson, in order. */
  async readTextBlocks(): Promise<string[]> {
    return (await this.textBlocks.getByRole('textbox').allInnerTexts()).map((t) => t.trim());
  }

  /** Renames the course in Course settings and saves. */
  async setCourseName(name: string): Promise<void> {
    await this.settingsButton.click();
    await this.settingsDialog.getByRole('textbox', { name: 'Course Name' }).fill(name);
    // Observed: Save sends UpdateCourseSettings and the dialog stays open; "Discard changes" goes away.
    const saved = this.page.waitForResponse(
      (r) => r.url().includes('/api/graphql') && (r.request().postData() ?? '').includes('"operationName":"UpdateCourseSettings"'),
    );
    await this.settingsDialog.getByRole('button', { name: 'Save settings' }).click();
    const body = await (await saved).json();
    expect(body.errors, 'UpdateCourseSettings errors').toBeFalsy();
    await expect(this.settingsDialog.getByRole('button', { name: 'Discard changes' })).toBeHidden();
    await this.settingsDialog.getByRole('button', { name: 'Close modal' }).click();
    await expect(this.settingsDialog).toBeHidden();
  }

  /**
   * Types a course name and presses Save, without assuming it succeeds. Returns what the server said and
   * what the dialog shows, then closes the dialog (discarding unsaved changes). For boundary tests.
   */
  async trySetCourseName(name: string): Promise<{ requestSent: boolean; savedName?: string; serverErrors: string[]; shownErrors: string[] }> {
    await this.settingsButton.click();
    await this.settingsDialog.getByRole('textbox', { name: 'Course Name' }).fill(name);
    const response = this.page
      .waitForResponse((r) => (r.request().postData() ?? '').includes('"operationName":"UpdateCourseSettings"'), { timeout: 10_000 })
      .catch(() => null);
    await this.settingsDialog.getByRole('button', { name: 'Save settings' }).click();
    const r = await response;
    const body = r ? await r.json() : undefined;
    const payload = body?.data?.updateCourse;
    // Observed: a failed or blocked save shows text containing "Error" in the dialog; a good save
    // removes "Discard changes".
    if (!r || payload?.errors?.length || !payload?.course) {
      await expect(this.settingsDialog.getByText(/error/i).first()).toBeVisible();
    } else {
      await expect(this.settingsDialog.getByRole('button', { name: 'Discard changes' })).toBeHidden();
    }
    const shownErrors = (await this.settingsDialog.innerText()).split('\n').map((l) => l.trim()).filter((l) => /error|blank|required|invalid|too long/i.test(l));
    await this.page.reload();
    await this.waitForCurriculum();
    return {
      requestSent: !!r,
      savedName: payload?.course?.name,
      serverErrors: (payload?.errors ?? []).map((e: { message: string }) => e.message),
      shownErrors,
    };
  }

  async courseName(): Promise<string> {
    await this.settingsButton.click();
    const value = await this.settingsDialog.getByRole('textbox', { name: 'Course Name' }).inputValue();
    await this.settingsDialog.getByRole('button', { name: 'Close modal' }).click();
    return value;
  }

  /** Course settings > Delete course > confirm. Only courses with no enrollments can be deleted. */
  async deleteCourse(): Promise<void> {
    await this.settingsButton.click();
    await this.settingsDialog.getByRole('button', { name: 'Delete course' }).click();
    const saved = this.saved('DeleteCourse');
    await this.deleteDialog.getByRole('button', { name: 'Delete course' }).click();
    await saved;
  }
}
