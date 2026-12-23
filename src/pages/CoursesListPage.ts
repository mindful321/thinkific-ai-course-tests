import { expect, Locator, Page } from '@playwright/test';

/** Admin course list at /manage/courses: a grid with one row per course, or an empty state. */
export class CoursesListPage {
  readonly grid: Locator;
  readonly emptyStateCreate: Locator;
  readonly newCourseButton: Locator;

  constructor(private readonly page: Page) {
    this.grid = page.getByRole('grid', { name: 'Courses grid' });
    this.emptyStateCreate = page.getByRole('button', { name: 'Create a course' });
    this.newCourseButton = page.getByRole('button', { name: 'New course' });
  }

  async open(): Promise<void> {
    await this.page.goto('/manage/courses');
    // The grid is drawn before its rows load, and reading it then looks like "no courses". Wait for the first card.
    const firstCard = this.grid.getByRole('heading', { level: 2 });
    await expect(firstCard.or(this.emptyStateCreate).first()).toBeVisible({ timeout: 30_000 });
  }

  /** Names of every course card shown (the page size of 25 is plenty for a test school). */
  async courseNames(): Promise<string[]> {
    if (!(await this.grid.isVisible())) return [];
    return this.grid.getByRole('heading', { level: 2 }).allInnerTexts();
  }
}
