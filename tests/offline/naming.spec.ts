import { test, expect } from '@playwright/test';
import { courseName, parseCourseName, COURSE_PREFIX } from '../../src/fixtures/naming';

test.describe('course naming', { tag: '@offline' }, () => {
  const ctx = { runId: '12345', shard: 2, worker: 1 };

  test('builds a prefixed, unique, parseable name', () => {
    const name = courseName('AI Create: Sourdough!', ctx);
    expect(name).toBe('e2e-12345-2-1-ai-create-sourdough');
    expect(name.startsWith(COURSE_PREFIX)).toBe(true);
    expect(parseCourseName(name)).toEqual({ ...ctx, slug: 'ai-create-sourdough' });
  });

  test('different workers never collide', () => {
    expect(courseName('x', ctx)).not.toBe(courseName('x', { ...ctx, worker: 2 }));
  });

  test('ignores courses that are not ours', () => {
    expect(parseCourseName('My real course')).toBeNull();
    expect(parseCourseName('e2e-notes')).toBeNull();
  });

  test('rejects an empty slug', () => {
    expect(() => courseName('!!!', ctx)).toThrow();
  });
});
