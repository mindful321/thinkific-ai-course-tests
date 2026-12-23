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
