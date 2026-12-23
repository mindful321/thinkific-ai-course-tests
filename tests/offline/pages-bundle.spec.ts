import { test, expect } from '@playwright/test';
import { rowsFromHtmlReport, testTable, a11ySummary, laneCounts, summarize, traceabilityTable } from '../../scripts/build-pages-bundle';
import { zip } from './zip-helper';

// A fake Playwright HTML report: the real format embeds a base64 zip of JSON files.
function fakeHtmlReport() {
  const file = {
    fileId: 'f1',
    fileName: 'tests/live/x.spec.ts',
    tests: [
      {
        title: 'CUJ-1 create a course',
        projectName: 'live',
        outcome: 'expected',
        annotations: [
          { type: 'requirement', description: 'REQ-CREATE-AI' },
          { type: 'a11y', description: 'outline-empty: 2 rules failed; nodes by impact {}' },
        ],
        results: [{ retry: 0, duration: 30_000, errors: [] }],
      },
      {
        title: 'title-only create makes nothing',
        path: ['CUJ-4 input validation'],
        projectName: 'live',
        outcome: 'expected',
        annotations: [{ type: 'requirement', description: 'REQ-VALIDATION' }, { type: 'finding', description: 'PLANTED-FINDING-DETAIL' }, { type: 'fail' }],
        results: [{ retry: 0, duration: 5_000, errors: [{ message: 'Received https://planted-school.example.test/manage' }] }],
      },
      {
        title: 'spaces-only name shows the reason',
        projectName: 'live-phone-iphone',
        outcome: 'expected',
        tags: ['@live', '@known-issue'],
        annotations: [],
        results: [{ retry: 0, duration: 3_000 }],
      },
      {
        title: 'reorder lessons',
        projectName: 'stubbed-ai',
        outcome: 'flaky',
        annotations: [{ type: 'known-failure', description: 'PLANTED-FINDING-2' }],
        results: [{ retry: 0, duration: 1_000 }, { retry: 1, duration: 2_000 }],
      },
    ],
  };
  const data = zip({ 'report.json': JSON.stringify({ startTime: Date.UTC(2026, 11, 22, 20, 30) }), 'f1.json': JSON.stringify(file) });
  return `<html><body><template id="playwrightReportBase64">data:application/zip;base64,${data.toString('base64')}</template></body></html>`;
}

test.describe('Pages bundle: public summary of live runs', { tag: ['@offline'] }, () => {
  test('reads tests from an HTML report', async () => {
    const { rows, startTime } = rowsFromHtmlReport(fakeHtmlReport());
    expect(startTime).toBe(Date.UTC(2026, 11, 22, 20, 30));
    expect(rows.map((r) => [r.title, r.lane, r.outcome, r.retries])).toEqual([
      ['CUJ-1 create a course', 'live', 'passed', 0],
      ['CUJ-4 input validation › title-only create makes nothing', 'live', 'passed', 0],
      ['spaces-only name shows the reason', 'live-phone-iphone', 'passed', 0],
      ['reorder lessons', 'stubbed-ai', 'flaky', 1],
    ]);
    // The test.fail() run is an expected failure, not a pass.
    expect(laneCounts(rows).get('live')).toEqual({ passed: 1, failed: 0, flaky: 0, skipped: 0, expectedFailures: 1 });
  });

  test('the published table drops issue details, errors and known-issue tests', async () => {
    const html = testTable(rowsFromHtmlReport(fakeHtmlReport()).rows);
    expect(html).not.toContain('PLANTED-FINDING');
    expect(html).not.toContain('planted-school');
    expect(html).not.toContain('title-only create makes nothing');
    expect(html).not.toContain('spaces-only name shows the reason');
    expect(html).toContain('2 more test runs are linked to known product issues: 1 failed as expected');
    expect(html).toContain('1 passed (the issue is checked inside an otherwise passing test)');
    expect(html).toContain('CUJ-1 create a course');
  });

  test('accessibility counts come from a11y annotations', async () => {
    expect(a11ySummary(rowsFromHtmlReport(fakeHtmlReport()).rows)).toEqual([{ state: 'outline-empty', rules: 2 }]);
  });

  test('summary.json keeps only public fields', async () => {
    const text = JSON.stringify(summarize(fakeHtmlReport()));
    expect(text).not.toContain('PLANTED-FINDING');
    expect(text).not.toContain('planted-school');
    expect(text).not.toContain('annotations');
    expect(text).toContain('"knownIssue":true');
    expect(text).not.toContain('title-only create makes nothing');
    expect(text).not.toContain('spaces-only name shows the reason');
  });

  test('traceability maps requirements to tests without naming known issues', async () => {
    const summary = summarize(fakeHtmlReport());
    expect(summary.tests[0].requirements).toEqual(['REQ-CREATE-AI']);
    const html = traceabilityTable(summary.tests.map((t) => ({ ...t, annotations: [] })))!;
    expect(html).toContain('REQ-CREATE-AI');
    expect(html).toContain('REQ-VALIDATION');
    expect(html).toContain('known product issue (reported privately)');
    expect(html).not.toContain('title-only create makes nothing');
  });
});
