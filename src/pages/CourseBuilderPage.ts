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
    // Observed at phone sizes: the curriculum is hidden behind "Toggle course navigation" in the lesson editor.
    const toggle = this.frame.getByRole('button', { name: 'Toggle course navigation' });
    await expect(this.curriculum.or(toggle).first()).toBeVisible({ timeout: 30_000 });
    if (!(await this.curriculum.isVisible())) await toggle.click();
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

  /** A lesson's link in the curriculum tree. */
  lessonLink(title: string): Locator {
    return this.curriculum.getByRole('link', { name: title, exact: true });
  }

  /** The lesson editor's title button, shown while that lesson is open. */
  lessonEditor(title: string): Locator {
    return this.frame.getByRole('button', { name: `Edit lesson title: ${title}`, exact: true });
  }

  /** Inline message for a lesson or chapter name over 255 characters (wording differs between the two). */
  get nameLimitMessage(): Locator {
    return this.curriculum.getByText(/255 characters/).first();
  }

  /**
   * A failed save, as observed by hand: a short-lived "Failed to create lesson. Please try again." (a role=status
   * region, gone within 10 s) and a lasting "Failed to make changes. Last saved at ..." in the header.
   */
  get saveFailure(): Locator {
    const text = /Failed to (create lesson|make changes)/;
    return this.frame.getByText(text).or(this.page.getByText(text)).first();
  }

  /** Opens a lesson's or chapter's rename box from its actions menu and returns the box, without saving. */
  async openRenameBox(kind: 'lesson' | 'chapter', current: string): Promise<Locator> {
    const label = kind === 'lesson' ? 'Lesson' : 'Chapter';
    await this.curriculum.getByRole('button', { name: `${label} actions for ${current}`, exact: true }).click();
    await this.frame.getByRole('menuitem', { name: `Rename ${kind}` }).click();
    return this.curriculum.getByRole('textbox', { name: `New ${kind} name` });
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
    const saved = this.saved('CreateCanvasLesson');
    await this.submitNewLesson(chapterIndex, name);
    await saved;
    // Observed: after saving, the builder opens the new lesson. A click on "Add lesson" during that
    // transition was lost, so wait until the lesson's page and its link in the tree have both rendered.
    await expect(this.lessonEditor(name)).toBeVisible();
    await expect(this.lessonLink(name)).toBeVisible();
    await expect(this.curriculum.getByRole('textbox', { name: 'New lesson name' })).toBeHidden();
  }

  /** Types a new lesson's name under the chapter at `chapterIndex` and clicks Save, without waiting for the result. */
  async submitNewLesson(chapterIndex: number, name: string): Promise<void> {
    await this.curriculum.getByRole('button', { name: 'Add lesson' }).nth(chapterIndex).click();
    await this.curriculum.getByRole('textbox', { name: 'New lesson name' }).fill(name);
    await this.curriculum.getByRole('button', { name: 'Save' }).click();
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
    await this.moveByKeyboard(`Reorder lesson: ${title}`, title, steps, 'ReorderLesson');
  }

  /** Same as moveLessonByKeyboard, for a chapter (observed: saves with ReorderChapter). */
  async moveChapterByKeyboard(title: string, steps: number): Promise<void> {
    await this.moveByKeyboard(`Reorder chapter: ${title}`, title, steps, 'ReorderChapter');
  }

  private async moveByKeyboard(handleName: string, title: string, steps: number, operation: string): Promise<void> {
    // Observed: Space picks up (aria-pressed="true"), each arrow is announced in the live region
    // "Moved to position N of M ...", and Space drops ("Dropped <title>") then saves.
    // Arrows sent before the previous move is announced were lost, so each one waits for its announcement.
    const handle = this.curriculum.getByRole('button', { name: handleName, exact: true });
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
    const saved = this.saved(operation);
    await handle.page().keyboard.press('Space');
    await expect(live).toContainText(`Dropped ${title}`);
    await saved;
  }

  /** "Add chapter" at the bottom of the curriculum (observed: inline "New chapter name" box, saves with CreateChapter). */
  async addChapter(name: string): Promise<void> {
    await this.curriculum.getByRole('button', { name: 'Add chapter' }).click();
    await this.saveNewChapter(name);
  }

  /** Chapter actions > "Add chapter below". */
  async addChapterBelow(after: string, name: string): Promise<void> {
    await this.curriculum.getByRole('button', { name: `Chapter actions for ${after}`, exact: true }).click();
    await this.frame.getByRole('menuitem', { name: 'Add chapter below' }).click();
    await this.saveNewChapter(name);
  }

  private async saveNewChapter(name: string): Promise<void> {
    const box = this.curriculum.getByRole('textbox', { name: 'New chapter name' });
    await box.fill(name);
    const saved = this.saved('CreateChapter');
    await box.press('Enter');
    await saved;
    await expect(this.curriculum.getByRole('button', { name: `Chapter actions for ${name}`, exact: true }).locator('visible=true')).toBeVisible();
  }

  /** Chapter actions > Delete chapter > confirm (observed: saves with RemoveChapter). */
  async deleteChapter(title: string): Promise<void> {
    await this.curriculum.getByRole('button', { name: `Chapter actions for ${title}`, exact: true }).click();
    await this.frame.getByRole('menuitem', { name: 'Delete chapter' }).click();
    const saved = this.saved('RemoveChapter');
    await this.frame.getByRole('dialog', { name: 'Delete chapter' }).getByRole('button', { name: 'Delete' }).click();
    await saved;
  }

  /** The visible "Publish" menu button in the top bar (it renders twice; one copy is hidden). */
  get publishMenu(): Locator {
    return this.page.getByTestId('publish-action-menu').locator('visible=true');
  }

  /** Publish menu > "Publish now": returns the dialog, before it is confirmed. */
  async openPublishDialog(): Promise<Locator> {
    await this.publishMenu.click();
    await this.page.getByRole('menuitem', { name: /^Publish now/ }).click();
    const dialog = this.page.getByTestId('product-publish-modal');
    await expect(dialog).toBeVisible();
    return dialog;
  }

  /** The publish dialog's notice about empty lessons, and its "Review" link. */
  publishDialogEmptyContent(dialog: Locator): { notice: Locator; reviewLink: Locator } {
    return { notice: dialog.getByText(/Review empty content/i), reviewLink: dialog.getByRole('link', { name: 'Review' }) };
  }

  /** Publishes the course and returns the landing page path from the "Your course is published" dialog. */
  async publishNow(): Promise<string> {
    const dialog = await this.openPublishDialog();
    await dialog.getByRole('button', { name: 'Publish' }).click();
    const done = this.page.getByRole('dialog', { name: 'Your course is published' });
    await expect(done).toBeVisible({ timeout: 60_000 });
    const url = /https:\/\/\S+?(\/courses\/\S+)/.exec(await done.innerText())?.[1];
    if (!url) throw new Error('No course link in the published dialog');
    await done.getByRole('button', { name: 'Close modal' }).click();
    return url;
  }

  /**
   * Observed: after a published course is edited, the top bar shows "Publish changes" and visitors keep
   * seeing the last published version until it is clicked.
   */
  get publishChangesButton(): Locator {
    return this.page.getByRole('button', { name: 'Publish changes' }).locator('visible=true');
  }

  /** Observed: no confirmation; sends PublishCourseContent and shows "Successfully published changes". */
  async publishChanges(): Promise<void> {
    await this.publishChangesButton.click();
    await expect(this.page.getByRole('status').filter({ hasText: 'Successfully published changes' })).toBeVisible({ timeout: 60_000 });
  }

  /** Publish menu > Unpublish > confirm. Waits until the menu offers "Publish" again. */
  async unpublish(): Promise<void> {
    await this.publishMenu.click();
    await this.page.getByRole('menuitem', { name: 'Unpublish' }).click();
    await this.page.getByRole('dialog', { name: 'Unpublish course' }).getByRole('button', { name: 'Unpublish' }).click();
    await expect(this.publishMenu).toHaveText('Publish', { timeout: 30_000 });
  }

  /** Opens a lesson's editor from the curriculum tree (link named after the lesson). */
  async openLesson(title: string): Promise<void> {
    await this.lessonLink(title).click();
    await this.page.waitForURL(/\/contents\/\d+/);
    await expect(this.lessonEditor(title)).toBeVisible();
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
  /**
   * Types the name the way a person does, key by key, so the field's own limits apply: the Course Name box
   * has maxlength=255, and fill() would set a longer value directly and skip that limit.
   * `typedValue` is what the box held after typing, before saving.
   */
  async trySetCourseName(name: string): Promise<{ requestSent: boolean; typedValue: string; shownWhileTyping: string[]; savedName?: string; serverErrors: string[]; shownErrors: string[] }> {
    await this.settingsButton.click();
    const box = this.settingsDialog.getByRole('textbox', { name: 'Course Name' });
    await box.clear();
    if (name) await box.pressSequentially(name);
    const typedValue = await box.inputValue();
    // A counter or limit message for the name, shown while typing. Only lines naming the 255 limit count:
    // the description box has its own character counter, which must not be mistaken for one.
    const shownWhileTyping = (await this.settingsDialog.innerText()).split('\n').map((l) => l.trim())
      .filter((l) => /\b255\b/.test(l));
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
      typedValue,
      shownWhileTyping,
      savedName: payload?.course?.name,
      serverErrors: (payload?.errors ?? []).map((e: { message: string }) => e.message),
      shownErrors,
    };
  }

  async courseName(): Promise<string> {
    // Observed at phone sizes: "Course settings" moves into a menu, and the page heading reads "Edit <name>".
    const phoneHeading = this.page.getByRole('heading', { level: 1, name: /^Edit / });
    if (!(await this.settingsButton.isVisible()) && (await phoneHeading.isVisible())) {
      return (await phoneHeading.innerText()).replace(/^Edit /, '');
    }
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
