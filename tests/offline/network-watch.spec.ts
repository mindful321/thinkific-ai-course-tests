import { test, expect } from '@playwright/test';
import { findUserErrors, NetworkWatch, secretsToFind } from '../../src/fixtures/network-watch';

test.describe('network watch helpers', { tag: ['@offline'] }, () => {
  test('finds non-empty userErrors at any depth', () => {
    const body = { data: { a: { userErrors: null }, b: [{ c: { userErrors: [{ message: 'Example user error' }] } }] } };
    const found = findUserErrors(body);
    expect(found).toHaveLength(1);
    expect(found[0]).toContain('$.data.b[0].c.userErrors');
    expect(found[0]).toContain('Example user error');
  });

  test('finds errors nested in a mutation payload, but not the top-level GraphQL errors', () => {
    const body = { data: { updateCourse: { course: null, errors: [{ message: 'Example validation error' }] } }, errors: [] };
    expect(findUserErrors(body)).toEqual([expect.stringContaining('$.data.updateCourse.errors')]);
  });

  test('ignores null and empty userErrors', () => {
    expect(findUserErrors({ data: { x: { userErrors: [] }, y: { userErrors: null } } })).toEqual([]);
  });
});

test('self-test: a planted credential in a URL is caught, raw or encoded', { tag: ['@offline'] }, async ({ browser }) => {
  // Nothing leaves the machine: the planted host is answered locally.
  const watch = new NetworkWatch(secretsToFind([['email', 'planted.user+e2e@example.test'], ['password', 'Pl@nted pass!']]));
  const context = await browser.newContext();
  await context.route('https://planted.invalid/**', (route) => route.fulfill({ body: 'ok' }));
  watch.attach(context);
  const page = await context.newPage();
  await page.goto('https://planted.invalid/start');
  await page.evaluate(() => fetch(`https://planted.invalid/a?u=${encodeURIComponent('planted.user+e2e@example.test')}`));
  await page.evaluate(() => fetch('https://planted.invalid/b?p=Pl%40nted+pass%21'));
  await page.evaluate(() => fetch('https://planted.invalid/clean'));
  await context.close();
  const leaks = watch.findings.filter((f) => f.kind === 'credential-in-url');
  expect(leaks.map((l) => l.detail.split(' ')[0]).sort()).toEqual(['email', 'password']);
  expect(leaks.every((l) => !l.url.includes('planted.user'))).toBe(true); // redacted in the report
});
