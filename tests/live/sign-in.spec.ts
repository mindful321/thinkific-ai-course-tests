import { test, expect, requirement } from '../../src/fixtures';
import { isBlockedHost } from '../../config/network';

/**
 * The cheapest possible live check: does the session globalSetup saved actually open the admin?
 * Run it alone first on a new runner (npm run test:signin) to find out whether sign-in works there
 * before spending AI generations on the real journeys.
 */
test('saved session opens the admin courses page', {
  tag: ['@live', '@smoke', '@signin', '@cross-browser', '@phone'],
  annotation: requirement('REQ-AUTH-1'),
}, async ({ page }) => {
  await page.context().route(isBlockedHost, (route) => route.abort());
  await page.goto('/manage/courses');

  // Observed in discovery: an expired or missing session redirects to /users/sign_in.
  await expect(page).not.toHaveURL(/\/users\/sign_in/);
  await expect(page).toHaveURL(/\/manage\/courses/);
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeVisible();
  // Empty school shows "Create a course"; with courses it shows "New course".
  await expect(page.getByRole('button', { name: /^(Create a course|New course)$/ })).toBeVisible();
});
