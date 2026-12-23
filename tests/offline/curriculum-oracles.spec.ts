import { test, expect } from '@playwright/test';
import {
  applyEdits,
  checkStructure,
  CurriculumTree,
  diffTrees,
  lexicalRelevance,
} from '../../src/oracles/curriculum';

const tree = (): CurriculumTree => ({
  chapters: [
    { title: 'Getting started', lessons: [{ title: 'Welcome' }, { title: 'Tools you need' }] },
    { title: 'Your first starter', lessons: [{ title: 'Flour and water' }, { title: 'Feeding schedule' }] },
    { title: 'Baking day', lessons: [{ title: 'Shaping' }] },
  ],
});

test.describe('diffTrees', { tag: '@offline' }, () => {
  test('equal trees have no differences', () => {
    expect(diffTrees(tree(), tree())).toEqual([]);
  });

  test('ignores whitespace differences from rendering', () => {
    const actual = tree();
    actual.chapters[0].title = '  Getting   started ';
    expect(diffTrees(tree(), actual)).toEqual([]);
  });

  test('catches a missing chapter (truncated outline)', () => {
    const actual = tree();
    actual.chapters.pop();
    expect(diffTrees(tree(), actual)).toContainEqual({ kind: 'chapter-count', expected: 3, actual: 2 });
  });

  test('catches a renamed lesson', () => {
    const actual = tree();
    actual.chapters[1].lessons[0].title = 'Flour only';
    expect(diffTrees(tree(), actual)).toEqual([
      { kind: 'lesson-title', chapter: 1, lesson: 0, expected: 'Flour and water', actual: 'Flour only' },
    ]);
  });

  test('catches reordered chapters', () => {
    const actual = tree();
    actual.chapters.reverse();
    expect(diffTrees(tree(), actual).length).toBeGreaterThan(0);
  });

  test('catches an extra lesson', () => {
    const actual = tree();
    actual.chapters[2].lessons.push({ title: 'Extra' });
    expect(diffTrees(tree(), actual)).toContainEqual({ kind: 'lesson-count', chapter: 2, expected: 1, actual: 2 });
  });
});

test.describe('applyEdits', { tag: '@offline' }, () => {
  test('applies journey 2 edits in order without mutating the input', () => {
    const original = tree();
    const result = applyEdits(original, [
      { op: 'rename-lesson', chapter: 0, lesson: 1, title: 'What to buy' },
      { op: 'add-lesson', chapter: 2, title: 'Scoring the loaf' },
      { op: 'delete-lesson', chapter: 1, lesson: 1 },
      { op: 'rename-chapter', chapter: 1, title: 'Building a starter' },
    ]);
    expect(result).toEqual({
      chapters: [
        { title: 'Getting started', lessons: [{ title: 'Welcome' }, { title: 'What to buy' }] },
        { title: 'Building a starter', lessons: [{ title: 'Flour and water' }] },
        { title: 'Baking day', lessons: [{ title: 'Shaping' }, { title: 'Scoring the loaf' }] },
      ],
    });
    expect(original).toEqual(tree());
  });

  test('moves chapters and lessons (journey 7)', () => {
    const result = applyEdits(tree(), [
      { op: 'move-chapter', from: 2, to: 0 },
      { op: 'move-lesson', chapter: 1, from: 1, to: 0 },
    ]);
    expect(result.chapters.map((c) => c.title)).toEqual(['Baking day', 'Getting started', 'Your first starter']);
    expect(result.chapters[1].lessons.map((l) => l.title)).toEqual(['Tools you need', 'Welcome']);
  });

  test('rejects out-of-range indexes instead of silently doing nothing', () => {
    expect(() => applyEdits(tree(), [{ op: 'delete-lesson', chapter: 0, lesson: 5 }])).toThrow(RangeError);
    expect(() => applyEdits(tree(), [{ op: 'rename-chapter', chapter: 9, title: 'x' }])).toThrow(RangeError);
  });
});

test.describe('checkStructure', { tag: '@offline' }, () => {
  test('a well-formed outline has no violations', () => {
    expect(checkStructure(tree())).toEqual([]);
  });

  test('empty generation: zero chapters', () => {
    expect(checkStructure({ chapters: [] }).map((v) => v.rule)).toContain('too-few-chapters');
  });

  test('chapter with no lessons', () => {
    const t = tree();
    t.chapters[2].lessons = [];
    expect(checkStructure(t)).toContainEqual({ path: 'chapters[2]', rule: 'too-few-lessons', detail: '0' });
  });

  test('duplicate lesson within one chapter', () => {
    const t = tree();
    t.chapters[0].lessons.push({ title: 'welcome' });
    expect(checkStructure(t).map((v) => v.rule)).toContain('duplicate-lesson');
  });

  test('same lesson title in different chapters is allowed', () => {
    const t = tree();
    t.chapters[2].lessons.push({ title: 'Welcome' });
    expect(checkStructure(t)).toEqual([]);
  });

  for (const [label, title] of [
    ['undefined', 'Lesson undefined'],
    ['[object Object]', '[object Object]'],
    ['raw JSON', '{"title": "Intro"}'],
    ['HTML tag', '<p>Intro</p>'],
    ['markdown fence', '```Intro```'],
    ['template placeholder', 'Intro to {{topic}}'],
  ] as const) {
    test(`flags broken output: ${label}`, () => {
      const t = tree();
      t.chapters[0].lessons[0].title = title;
      expect(checkStructure(t)).toContainEqual({ path: 'chapters[0].lessons[0]', rule: 'broken-output', detail: label });
    });
  }

  test('ordinary punctuation and words containing "null" are not flagged', () => {
    const t = tree();
    t.chapters[0].lessons[0].title = 'Annulling a contract: what, why & when?';
    t.chapters[0].lessons[1].title = 'The "why": first principles';
    expect(checkStructure(t)).toEqual([]);
  });

  test('flags empty and untrimmed titles', () => {
    const t = tree();
    t.chapters[0].title = '   ';
    t.chapters[1].title = ' Padded';
    const rules = checkStructure(t).map((v) => `${v.path}:${v.rule}`);
    expect(rules).toContain('chapters[0]:empty-title');
    expect(rules).toContain('chapters[1]:untrimmed');
  });
});

test.describe('lexicalRelevance (report only)', { tag: '@offline' }, () => {
  test('matches prompt keywords anywhere in the outline', () => {
    const r = lexicalRelevance(tree(), ['starter', 'sourdough']);
    expect(r).toEqual({ matched: ['starter'], missed: ['sourdough'], relevant: true });
  });

  test('reports irrelevant output', () => {
    expect(lexicalRelevance(tree(), ['excel']).relevant).toBe(false);
  });
});
