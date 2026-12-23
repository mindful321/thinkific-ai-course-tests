/**
 * Pure functions over a course outline. No Playwright, no DOM: page objects read the tree,
 * these decide whether it is right. Kept pure so the offline lane can unit-test them.
 */

export interface Lesson {
  title: string;
}
export interface Chapter {
  title: string;
  lessons: Lesson[];
}
export interface CurriculumTree {
  chapters: Chapter[];
}

export interface Bounds {
  minChapters: number;
  maxChapters: number;
  minLessonsPerChapter: number;
  maxTitleLength: number;
}

/** Placeholder bounds. Replace with limits observed in discovery before any live test relies on them. */
export const DEFAULT_BOUNDS: Bounds = {
  minChapters: 1,
  maxChapters: 50,
  minLessonsPerChapter: 1,
  maxTitleLength: 255,
};

/** Collapses whitespace runs and trims, so rendering differences don't count as changes. */
export function normalizeTitle(title: string): string {
  return title.replace(/\s+/g, ' ').trim();
}

export function normalizeTree(tree: CurriculumTree): CurriculumTree {
  return {
    chapters: tree.chapters.map((c) => ({
      title: normalizeTitle(c.title),
      lessons: c.lessons.map((l) => ({ title: normalizeTitle(l.title) })),
    })),
  };
}

// ---------------------------------------------------------------------------------------------
// Tree comparison
// ---------------------------------------------------------------------------------------------

export type TreeDifference =
  | { kind: 'chapter-count'; expected: number; actual: number }
  | { kind: 'chapter-title'; chapter: number; expected: string; actual: string }
  | { kind: 'lesson-count'; chapter: number; expected: number; actual: number }
  | { kind: 'lesson-title'; chapter: number; lesson: number; expected: string; actual: string };

/**
 * Ordered, position-by-position comparison. Any extra, missing, renamed or reordered node
 * shows up as at least one difference. An empty result means the trees are equal.
 */
export function diffTrees(expected: CurriculumTree, actual: CurriculumTree): TreeDifference[] {
  const e = normalizeTree(expected);
  const a = normalizeTree(actual);
  const diffs: TreeDifference[] = [];

  if (e.chapters.length !== a.chapters.length) {
    diffs.push({ kind: 'chapter-count', expected: e.chapters.length, actual: a.chapters.length });
  }
  const shared = Math.min(e.chapters.length, a.chapters.length);
  for (let ci = 0; ci < shared; ci++) {
    const ec = e.chapters[ci];
    const ac = a.chapters[ci];
    if (ec.title !== ac.title) {
      diffs.push({ kind: 'chapter-title', chapter: ci, expected: ec.title, actual: ac.title });
    }
    if (ec.lessons.length !== ac.lessons.length) {
      diffs.push({ kind: 'lesson-count', chapter: ci, expected: ec.lessons.length, actual: ac.lessons.length });
    }
    const sharedLessons = Math.min(ec.lessons.length, ac.lessons.length);
    for (let li = 0; li < sharedLessons; li++) {
      if (ec.lessons[li].title !== ac.lessons[li].title) {
        diffs.push({
          kind: 'lesson-title',
          chapter: ci,
          lesson: li,
          expected: ec.lessons[li].title,
          actual: ac.lessons[li].title,
        });
      }
    }
  }
  return diffs;
}

// ---------------------------------------------------------------------------------------------
// Expected tree after edits (journey 2)
// ---------------------------------------------------------------------------------------------

export type EditOp =
  | { op: 'rename-chapter'; chapter: number; title: string }
  | { op: 'rename-lesson'; chapter: number; lesson: number; title: string }
  | { op: 'add-lesson'; chapter: number; title: string; at?: number }
  | { op: 'delete-lesson'; chapter: number; lesson: number }
  | { op: 'move-chapter'; from: number; to: number }
  | { op: 'move-lesson'; chapter: number; from: number; to: number };

function assertIndex(index: number, length: number, what: string): void {
  if (!Number.isInteger(index) || index < 0 || index >= length) {
    throw new RangeError(`${what} index ${index} out of range (length ${length})`);
  }
}

function move<T>(items: T[], from: number, to: number): T[] {
  const copy = [...items];
  const [item] = copy.splice(from, 1);
  copy.splice(to, 0, item);
  return copy;
}

/** Returns a new tree with the operations applied in order. The input is not modified. */
export function applyEdits(tree: CurriculumTree, ops: EditOp[]): CurriculumTree {
  let chapters = normalizeTree(tree).chapters;
  for (const op of ops) {
    switch (op.op) {
      case 'rename-chapter':
        assertIndex(op.chapter, chapters.length, 'chapter');
        chapters = chapters.map((c, i) => (i === op.chapter ? { ...c, title: normalizeTitle(op.title) } : c));
        break;
      case 'move-chapter':
        assertIndex(op.from, chapters.length, 'chapter');
        assertIndex(op.to, chapters.length, 'chapter');
        chapters = move(chapters, op.from, op.to);
        break;
      default: {
        assertIndex(op.chapter, chapters.length, 'chapter');
        const lessons = [...chapters[op.chapter].lessons];
        if (op.op === 'rename-lesson') {
          assertIndex(op.lesson, lessons.length, 'lesson');
          lessons[op.lesson] = { title: normalizeTitle(op.title) };
        } else if (op.op === 'add-lesson') {
          const at = op.at ?? lessons.length;
          if (at < 0 || at > lessons.length) throw new RangeError(`lesson insert index ${at} out of range`);
          lessons.splice(at, 0, { title: normalizeTitle(op.title) });
        } else if (op.op === 'delete-lesson') {
          assertIndex(op.lesson, lessons.length, 'lesson');
          lessons.splice(op.lesson, 1);
        } else {
          assertIndex(op.from, lessons.length, 'lesson');
          assertIndex(op.to, lessons.length, 'lesson');
          lessons.splice(0, lessons.length, ...move(lessons, op.from, op.to));
        }
        const chapterIndex = op.chapter;
        chapters = chapters.map((c, i) => (i === chapterIndex ? { ...c, lessons } : c));
      }
    }
  }
  return { chapters };
}

// ---------------------------------------------------------------------------------------------
// Structure invariants (block CI)
// ---------------------------------------------------------------------------------------------

/** Text that means generation or rendering broke, not that the model chose odd words. */
const BROKEN_PATTERNS: Array<[string, RegExp]> = [
  ['undefined', /\bundefined\b/i],
  ['null', /^\s*null\s*$/i],
  ['NaN', /\bNaN\b/],
  ['[object Object]', /\[object Object\]/],
  ['raw JSON', /^\s*[{[][\s\S]*[}\]]\s*$/],
  ['HTML tag', /<\/?[a-z][a-z0-9-]*(\s[^>]*)?>/i],
  ['markdown fence', /```/],
  ['template placeholder', /\{\{[^}]*\}\}|\$\{[^}]*\}/],
];

export interface Violation {
  path: string;
  rule: string;
  detail: string;
}

function checkTitle(path: string, title: string, bounds: Bounds, out: Violation[]): void {
  if (title !== title.trim()) out.push({ path, rule: 'untrimmed', detail: JSON.stringify(title) });
  if (title.trim().length === 0) out.push({ path, rule: 'empty-title', detail: '' });
  if (title.length > bounds.maxTitleLength) {
    out.push({ path, rule: 'title-too-long', detail: `${title.length} > ${bounds.maxTitleLength}` });
  }
  for (const [name, pattern] of BROKEN_PATTERNS) {
    if (pattern.test(title)) out.push({ path, rule: 'broken-output', detail: name });
  }
}

/**
 * Checks the shape of a generated outline. Never checks wording: the model may say anything
 * reasonable, but it must produce a well-formed tree. Returns every violation, empty if valid.
 * Titles are checked as read (not normalized), so untrimmed titles are caught.
 */
export function checkStructure(tree: CurriculumTree, bounds: Bounds = DEFAULT_BOUNDS): Violation[] {
  const out: Violation[] = [];
  const n = tree.chapters.length;
  if (n < bounds.minChapters) out.push({ path: 'chapters', rule: 'too-few-chapters', detail: `${n}` });
  if (n > bounds.maxChapters) out.push({ path: 'chapters', rule: 'too-many-chapters', detail: `${n}` });

  const chapterTitles = new Map<string, number>();
  tree.chapters.forEach((chapter, ci) => {
    const cPath = `chapters[${ci}]`;
    checkTitle(cPath, chapter.title, bounds, out);
    const key = normalizeTitle(chapter.title).toLowerCase();
    if (key && chapterTitles.has(key)) {
      out.push({ path: cPath, rule: 'duplicate-chapter', detail: `same as chapters[${chapterTitles.get(key)}]` });
    } else chapterTitles.set(key, ci);

    if (chapter.lessons.length < bounds.minLessonsPerChapter) {
      out.push({ path: cPath, rule: 'too-few-lessons', detail: `${chapter.lessons.length}` });
    }
    const lessonTitles = new Map<string, number>();
    chapter.lessons.forEach((lesson, li) => {
      const lPath = `${cPath}.lessons[${li}]`;
      checkTitle(lPath, lesson.title, bounds, out);
      const lkey = normalizeTitle(lesson.title).toLowerCase();
      if (lkey && lessonTitles.has(lkey)) {
        out.push({ path: lPath, rule: 'duplicate-lesson', detail: `same as lessons[${lessonTitles.get(lkey)}]` });
      } else lessonTitles.set(lkey, li);
    });
  });
  return out;
}

// ---------------------------------------------------------------------------------------------
// Lexical relevance (report only, never blocks CI)
// ---------------------------------------------------------------------------------------------

export interface RelevanceResult {
  matched: string[];
  missed: string[];
  relevant: boolean;
}

/** Case-insensitive stem match of prompt keywords against every title. Report only. */
export function lexicalRelevance(tree: CurriculumTree, keywords: readonly string[]): RelevanceResult {
  const text = [
    ...tree.chapters.map((c) => c.title),
    ...tree.chapters.flatMap((c) => c.lessons.map((l) => l.title)),
  ]
    .join(' ')
    .toLowerCase();
  const matched = keywords.filter((k) => text.includes(k.toLowerCase()));
  return { matched, missed: keywords.filter((k) => !matched.includes(k)), relevant: matched.length > 0 };
}

export function formatDifferences(diffs: TreeDifference[]): string {
  return diffs
    .map((d) => {
      switch (d.kind) {
        case 'chapter-count':
          return `chapter count: expected ${d.expected}, got ${d.actual}`;
        case 'chapter-title':
          return `chapter ${d.chapter}: expected "${d.expected}", got "${d.actual}"`;
        case 'lesson-count':
          return `chapter ${d.chapter} lesson count: expected ${d.expected}, got ${d.actual}`;
        case 'lesson-title':
          return `chapter ${d.chapter} lesson ${d.lesson}: expected "${d.expected}", got "${d.actual}"`;
      }
    })
    .join('\n');
}
