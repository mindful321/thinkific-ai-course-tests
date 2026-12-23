import { Page, Route } from '@playwright/test';
import * as fs from 'fs';
import * as path from 'path';

/**
 * Stubbed-AI lane: replaces only the outline generation exchange (GraphQL on /private/graphql,
 * docs/DISCOVERY.md "Transport") with a recorded, sanitised response. Everything else is live.
 * Requests are fulfilled or aborted locally; nothing modified is sent to Thinkific.
 */
const FIXTURE = path.resolve(__dirname, '..', '..', 'tests', 'fixtures', 'ai', 'generate-course-outline.sourdough.json');

export interface GenerationFixture {
  recordedAt: string;
  createPromptExecution: { response: unknown };
  promptExecutionCompleted: { data: { promptExecution: { response: { text: string } } } };
}

export function loadGenerationFixture(): GenerationFixture {
  return JSON.parse(fs.readFileSync(FIXTURE, 'utf8')) as GenerationFixture;
}

/** The fixture's outline as the builder should show it. */
export function fixtureOutline(f: GenerationFixture = loadGenerationFixture()) {
  const raw = JSON.parse(f.promptExecutionCompleted.data.promptExecution.response.text) as {
    chapters: { title: string; lessons: string[] }[];
  };
  return { chapters: raw.chapters.map((c) => ({ title: c.title, lessons: c.lessons.map((title) => ({ title })) })) };
}

function operationName(route: Route): string | undefined {
  try {
    const body = JSON.parse(route.request().postData() ?? '{}');
    return (Array.isArray(body) ? body[0] : body)?.operationName;
  } catch {
    return undefined;
  }
}

export type StubMode = 'fail' | 'fixture';

/**
 * Installs the stub and returns a function that removes it. 'fail' aborts the generation request
 * (the failure UI seen in discovery); 'fixture' answers both generation calls from the recording.
 * Returns counters so a test can prove the stub was actually used.
 */
export async function stubGeneration(page: Page, mode: StubMode) {
  const fixture = loadGenerationFixture();
  const hits = { create: 0, poll: 0 };
  const handler = async (route: Route) => {
    const op = operationName(route);
    if (op === 'CreatePromptExecution') {
      hits.create++;
      if (mode === 'fail') return route.abort('failed');
      return route.fulfill({ json: fixture.createPromptExecution.response });
    }
    if (op === 'PromptExecution' && mode === 'fixture') {
      hits.poll++;
      return route.fulfill({ json: fixture.promptExecutionCompleted });
    }
    return route.fallback();
  };
  await page.route('**/private/graphql', handler);
  return { hits, recordedAt: fixture.recordedAt, remove: () => page.unroute('**/private/graphql', handler) };
}

/** One faked answer: an HTTP status with a body, optionally after a delay. */
export interface FakeAnswer {
  status?: number;
  json?: unknown;
  body?: string;
  headers?: Record<string, string>;
  delayMs?: number;
}

/** A completed generation whose outline text is `text` (raw, so a test can send malformed JSON too). */
export function completedWithText(text: string): unknown {
  const f = loadGenerationFixture();
  const done = JSON.parse(JSON.stringify(f.promptExecutionCompleted)) as GenerationFixture['promptExecutionCompleted'];
  done.data.promptExecution.response.text = text;
  return done;
}

/** A completed generation with the given outline. */
export function completedWithOutline(chapters: { title: string; lessons: string[] }[]): unknown {
  return completedWithText(JSON.stringify({ chapters }));
}

/**
 * Fakes chosen GraphQL operations inside this browser only (nothing is sent to Thinkific for them).
 * Operations not listed pass through untouched. Returns per-operation request counts.
 */
export async function fakeOperations(page: Page, answers: Record<string, FakeAnswer | (() => FakeAnswer)>) {
  const hits: Record<string, number> = {};
  const handler = async (route: Route) => {
    const op = operationName(route);
    const entry = op ? answers[op] : undefined;
    if (!op || !entry) return route.fallback();
    hits[op] = (hits[op] ?? 0) + 1;
    const answer = typeof entry === 'function' ? entry() : entry;
    if (answer.delayMs) await new Promise((resolve) => setTimeout(resolve, answer.delayMs));
    return route.fulfill({
      status: answer.status ?? 200,
      headers: answer.headers,
      ...(answer.json !== undefined ? { json: answer.json } : { body: answer.body ?? '' }),
    });
  };
  // Both GraphQL endpoints seen in discovery: generation uses /private/graphql, settings use /api/graphql.
  await page.route(GRAPHQL_ENDPOINTS, handler);
  return { hits, remove: () => page.unroute(GRAPHQL_ENDPOINTS, handler) };
}

const GRAPHQL_ENDPOINTS = /\/(private|api)\/graphql/;

/** The recorded "generation started" answer. */
export function generationStarted(): unknown {
  return loadGenerationFixture().createPromptExecution.response;
}

/** The recorded "still generating" poll answer. */
export function generationInProgress(): unknown {
  return (loadGenerationFixture() as unknown as { promptExecutionInProgress: unknown }).promptExecutionInProgress;
}
