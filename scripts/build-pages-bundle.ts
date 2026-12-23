/**
 * Builds the public GitHub Pages bundle.
 *
 * Usage: tsx scripts/build-pages-bundle.ts --ci <dir> [--evidence <dir>] [--matrix <dir>] --out <dir>
 *        tsx scripts/build-pages-bundle.ts --summarize <report/index.html> --out <evidence/DATE/summary.json>
 *
 *   --ci        the CI "report" artifact: playwright-report/ and report-data/{results,run}.json
 *   --evidence  the repo's evidence/ folder: one folder per run made outside GitHub Actions, each with
 *               run.json (where, why, command; optional commit) and summary.json
 *   --matrix    a kill-matrix artifact (kill-matrix.json)
 *   --summarize turns a local HTML report into summary.json (the only part of a live run that is
 *               committed): title, lane, result, duration, retries, known-issue flag, a11y counts.
 *               The raw report holds the school URL, error output and page snapshots, so it stays local.
 *
 * Output:
 *   index.html  landing page: live results run outside GitHub (summary only), this CI run's lanes,
 *               accessibility counts, kill matrix, traceability
 *   report/     the CI run's Playwright HTML report (GitHub Actions runs only the offline lane)
 *
 * The page is public, so evidence reports are never copied or committed. Only a summary is published: test title,
 * lane, result, duration and retries. Error messages, steps, attachments and annotations (which hold
 * product-issue notes) are dropped. Tests marked test.fail() for a known product issue are counted,
 * not listed. Every number comes from a file a real run produced; anything missing says "not run yet".
 */
import fs from 'fs';
import path from 'path';
import { unzip } from './leak-scan';

export type Outcome = 'passed' | 'failed' | 'flaky' | 'skipped';
export type TestRow = {
  title: string;
  lane: string;
  outcome: Outcome;
  durationMs: number;
  retries: number;
  knownIssue: boolean; // tagged @known-issue or marked test.fail(): linked to a privately reported product issue
  expectedFailure: boolean; // marked test.fail() and did fail: Playwright reports it as "expected", not a pass
  annotations: { type: string; description?: string }[];
};

const LANE_LABELS: Record<string, string> = {
  offline: 'Offline: no Thinkific calls (unit tests, harness and leak-scanner self-tests)',
  'stubbed-ai': 'Stubbed AI: real app, recorded AI generation response',
  live: 'Live: everything real',
  'live-firefox': 'Live, Firefox (@cross-browser tests)',
  'live-webkit': 'Live, WebKit (@cross-browser tests)',
  'live-phone-android': 'Live, Android phone viewport, Pixel 7 (@phone tests)',
  'live-phone-iphone': 'Live, iPhone viewport, iPhone 15 (@phone tests)',
};

const esc = (s: unknown) =>
  String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

function arg(name: string): string | undefined {
  const i = process.argv.indexOf(`--${name}`);
  return i > 0 ? process.argv[i + 1] : undefined;
}

function readJson<T>(file: string): T | undefined {
  return fs.existsSync(file) ? (JSON.parse(fs.readFileSync(file, 'utf8')) as T) : undefined;
}

const OUTCOME: Record<string, Outcome> = { expected: 'passed', unexpected: 'failed', flaky: 'flaky', skipped: 'skipped' };
type Annotation = { type: string; description?: string };
type JsonResult = { retry?: number; duration?: number };

function toRow(title: string, lane: string, status: string, results: JsonResult[], annotations: Annotation[], tags: string[] = []): TestRow {
  return {
    title,
    lane,
    outcome: OUTCOME[status] ?? 'skipped',
    durationMs: results.reduce((a, r) => a + (r.duration ?? 0), 0),
    retries: Math.max(0, ...results.map((r) => r.retry ?? 0)),
    knownIssue: tags.includes('@known-issue') || annotations.some((a) => a.type === 'fail'),
    expectedFailure: status === 'expected' && annotations.some((a) => a.type === 'fail'),
    annotations,
  };
}

// ---------- JSON reporter output (CI) ----------

type JsonTest = { projectName: string; status: string; annotations?: Annotation[]; results?: JsonResult[] };
type JsonSpec = { title: string; tags?: string[]; tests: JsonTest[] };
type JsonSuite = { title: string; suites?: JsonSuite[]; specs?: JsonSpec[] };

export function rowsFromJsonReport(results: { suites?: JsonSuite[] }): TestRow[] {
  const walk = (suites: JsonSuite[] = [], trail: string[]): TestRow[] =>
    suites.flatMap((s) => {
      const here = s.title && !s.title.endsWith('.ts') ? [...trail, s.title] : trail;
      return [
        ...(s.specs ?? []).flatMap((sp) =>
          sp.tests.map((t) =>
            toRow([...here, sp.title].join(' › '), t.projectName, t.status, t.results ?? [], t.annotations ?? [], (sp.tags ?? []).map(tag)),
          ),
        ),
        ...walk(s.suites, here),
      ];
    });
  return walk(results.suites, []);
}

// ---------- HTML report (evidence) ----------

type HtmlTest = {
  title: string;
  path?: string[];
  projectName: string;
  outcome: string;
  tags?: string[];
  annotations?: Annotation[];
  results?: JsonResult[];
};

// The JSON reporter stores tags without "@"; the HTML report keeps it.
const tag = (t: string) => (t.startsWith('@') ? t : `@${t}`);

/** Reads the data a Playwright HTML report embeds (a base64 zip of JSON files). */
export function rowsFromHtmlReport(html: string): { rows: TestRow[]; startTime?: number } {
  const m = html.match(/data:application\/zip;base64,([A-Za-z0-9+/=]+)/);
  if (!m) throw new Error('No embedded report data found in the HTML report');
  const rows: TestRow[] = [];
  let startTime: number | undefined;
  for (const f of unzip(Buffer.from(m[1], 'base64'))) {
    const data = JSON.parse(f.data.toString('utf8'));
    if (f.name === 'report.json') {
      startTime = data.startTime;
      continue;
    }
    for (const t of (data.tests ?? []) as HtmlTest[]) {
      rows.push(
        toRow([...(t.path ?? []), t.title].join(' › '), t.projectName, t.outcome, t.results ?? [], t.annotations ?? [], (t.tags ?? []).map(tag)),
      );
    }
  }
  return { rows, startTime };
}

// ---------- summaries ----------

type LaneCount = Record<Outcome, number> & { expectedFailures: number };

/** "passed" excludes expected failures, which get their own count. */
export function laneCounts(rows: TestRow[]) {
  const lanes = new Map<string, LaneCount>();
  for (const r of rows) {
    const c = lanes.get(r.lane) ?? { passed: 0, failed: 0, flaky: 0, skipped: 0, expectedFailures: 0 };
    if (r.expectedFailure) c.expectedFailures++;
    else c[r.outcome]++;
    lanes.set(r.lane, c);
  }
  return lanes;
}

/** Accessibility: annotations of type "a11y" shaped like "<state>: N rules failed; ...". */
export function a11ySummary(rows: TestRow[]) {
  const states = rows
    .flatMap((r) => r.annotations)
    .filter((a) => a.type === 'a11y' && a.description)
    .map((a) => a.description!.match(/^([^:]+):\s*(\d+) rules? failed/))
    .filter((m): m is RegExpMatchArray => !!m)
    .map((m) => ({ state: m[1], rules: Number(m[2]) }));
  return states.length ? states : undefined;
}

const fmtDuration = (ms: number) => (ms >= 60_000 ? `${(ms / 60_000).toFixed(1)} min` : `${Math.round(ms / 1000)} s`);

function laneTable(rows: TestRow[]) {
  const lanes = [...laneCounts(rows).entries()];
  const showExpected = lanes.some(([, c]) => c.expectedFailures > 0);
  const body = lanes
    .map(
      ([lane, c]) =>
        `<tr><td><span class="tag">${esc(lane)}</span> ${esc(LANE_LABELS[lane] ?? '')}</td>` +
        `<td>${c.passed}</td>${showExpected ? `<td>${c.expectedFailures}</td>` : ''}<td>${c.failed}</td><td>${c.flaky}</td><td>${c.skipped}</td></tr>`,
    )
    .join('');
  const total = (k: keyof LaneCount) => lanes.reduce((a, [, c]) => a + c[k], 0);
  const foot =
    lanes.length > 1
      ? `<tfoot><tr><th>Total (${rows.length})</th><th>${total('passed')}</th>${showExpected ? `<th>${total('expectedFailures')}</th>` : ''}` +
        `<th>${total('failed')}</th><th>${total('flaky')}</th><th>${total('skipped')}</th></tr></tfoot>`
      : '';
  return (
    `<table><thead><tr><th>Lane</th><th>Passed</th>${showExpected ? '<th>Failed as expected (known issue)</th>' : ''}` +
    `<th>Failed</th><th>Flaky</th><th>Skipped</th></tr></thead><tbody>${body}</tbody>${foot}</table>`
  );
}

/** Public test list: title, lane, result, time, retries. Known-issue tests are left out and counted. */
export function testTable(rows: TestRow[]) {
  const listed = rows.filter((r) => !r.knownIssue).sort((a, b) => a.lane.localeCompare(b.lane) || a.title.localeCompare(b.title));
  const hidden = rows.length - listed.length;
  const body = listed
    .map(
      (r) =>
        `<tr><td>${esc(r.title)}</td><td><span class="tag">${esc(r.lane)}</span></td><td class="${r.outcome}">${r.outcome}</td>` +
        `<td>${fmtDuration(r.durationMs)}</td><td>${r.retries}</td></tr>`,
    )
    .join('');
  const expected = rows.filter((r) => r.knownIssue && r.expectedFailure).length;
  const passedKnown = rows.filter((r) => r.knownIssue && !r.expectedFailure && r.outcome === 'passed').length;
  const breakdown = [
    expected ? `${expected} failed as expected (each is marked test.fail() because the product currently gets it wrong)` : '',
    passedKnown ? `${passedKnown} passed (the issue is checked inside an otherwise passing test)` : '',
  ]
    .filter(Boolean)
    .join(' and ');
  const note = hidden
    ? `<p class="muted">${hidden} more test run${hidden > 1 ? 's are' : ' is'} linked to known product issues: ${breakdown}. ` +
      `They are counted in the lane totals above and reported privately rather than listed here.</p>`
    : '';
  return `<table><thead><tr><th>Test</th><th>Lane</th><th>Result</th><th>Time</th><th>Retries</th></tr></thead><tbody>${body}</tbody></table>${note}`;
}

/** Renders an array of flat objects as a table, with no assumptions about its columns. */
function genericTable(rows: Record<string, unknown>[]) {
  if (!rows.length) return '<p>No rows.</p>';
  const cols = [...new Set(rows.flatMap((r) => Object.keys(r)))];
  const cell = (v: unknown) => esc(typeof v === 'object' && v !== null ? JSON.stringify(v) : (v ?? ''));
  return `<table><thead><tr>${cols.map((c) => `<th>${esc(c)}</th>`).join('')}</tr></thead><tbody>${rows
    .map((r) => `<tr>${cols.map((c) => `<td>${cell(r[c])}</td>`).join('')}</tr>`)
    .join('')}</tbody></table>`;
}

function rowsOf(data: unknown): Record<string, unknown>[] | undefined {
  if (Array.isArray(data)) return data as Record<string, unknown>[];
  if (data && typeof data === 'object') {
    for (const key of ['rows', 'mutants', 'requirements']) {
      const v = (data as Record<string, unknown>)[key];
      if (Array.isArray(v)) return v as Record<string, unknown>[];
    }
  }
  return undefined;
}

type EvidenceRun = { where: string; why: string; command: string; commit?: string };
type PublicRow = Omit<TestRow, 'annotations'> & { requirements?: string[] };
export type EvidenceSummary = { startTime?: number; tests: PublicRow[]; a11y?: { state: string; rules: number }[] };

const requirementsOf = (r: TestRow) =>
  r.annotations.filter((a) => a.type === 'requirement' && a.description).map((a) => a.description!);

/** Requirement -> tests that cover it, with each test's latest result. Known-issue tests show no title. */
export function traceabilityTable(rows: (TestRow & { requirements?: string[] })[]) {
  const byReq = new Map<string, string[]>();
  for (const r of rows) {
    for (const req of r.requirements ?? requirementsOf(r)) {
      const label = r.knownIssue
        ? 'known product issue (reported privately)'
        : `${esc(r.title)} <span class="tag">${esc(r.lane)}</span> <span class="${r.outcome}">${r.outcome}</span>`;
      byReq.set(req, [...(byReq.get(req) ?? []), label]);
    }
  }
  if (!byReq.size) return undefined;
  const body = [...byReq.entries()]
    .sort(([a], [b]) => a.localeCompare(b))
    .map(([req, tests]) => `<tr><td><span class="tag">${esc(req)}</span></td><td>${tests.join('<br>')}</td></tr>`)
    .join('');
  return `<table><thead><tr><th>Requirement</th><th>Covered by</th></tr></thead><tbody>${body}</tbody></table>`;
}

/** The sanitised form of a run: nothing but what the public page shows. */
export function summarize(html: string): EvidenceSummary {
  const { rows, startTime } = rowsFromHtmlReport(html);
  return {
    startTime,
    tests: rows.map((r) => ({
      // A known-issue test's title describes the issue, so it is not kept.
      title: r.knownIssue ? '(known product issue, reported privately)' : r.title,
      lane: r.lane,
      outcome: r.outcome,
      durationMs: r.durationMs,
      retries: r.retries,
      knownIssue: r.knownIssue,
      expectedFailure: r.expectedFailure,
      requirements: requirementsOf(r),
    })),
    a11y: a11ySummary(rows),
  };
}

export function evidenceSection(evidenceDir: string | undefined) {
  const empty = { html: '<p>No live runs recorded yet.</p>', a11y: undefined as EvidenceSummary['a11y'], rows: [] as TestRow[] };
  if (!evidenceDir || !fs.existsSync(evidenceDir)) return empty;
  const runs = fs
    .readdirSync(evidenceDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort()
    .reverse();
  const parts: string[] = [];
  let latestA11y: EvidenceSummary['a11y'];
  let latestRows: TestRow[] = [];
  for (const name of runs) {
    const dir = path.join(evidenceDir, name);
    const meta = readJson<EvidenceRun>(path.join(dir, 'run.json'));
    const summary = readJson<EvidenceSummary>(path.join(dir, 'summary.json'));
    if (!meta || !summary) {
      console.log(`evidence/${name}: skipped (needs run.json and summary.json)`);
      continue;
    }
    const rows: TestRow[] = summary.tests.map((t) => ({ ...t, annotations: [] }));
    const startTime = summary.startTime;
    if (!parts.length) {
      latestA11y = summary.a11y;
      latestRows = rows;
    }
    const when = startTime ? new Date(startTime).toISOString().replace('T', ' ').slice(0, 16) + ' UTC' : name;
    parts.push(`<section class="run">
<h3>Run of ${esc(when)}</h3>
<p class="banner"><strong>Run outside GitHub Actions.</strong> Where: ${esc(meta.where)}. Why: ${esc(meta.why)}</p>
<p>Command: <code>${esc(meta.command)}</code>${meta.commit ? `, commit <code>${esc(meta.commit.slice(0, 7))}</code>` : ''}.</p>
${laneTable(rows)}
${testTable(rows)}
</section>`);
  }
  return parts.length ? { html: parts.join('\n'), a11y: latestA11y, rows: latestRows } : empty;
}

function main() {
  const ciDir = arg('ci');
  const out = arg('out');
  const toSummarize = arg('summarize');
  if (toSummarize && out) {
    const summary = summarize(fs.readFileSync(toSummarize, 'utf8'));
    fs.writeFileSync(out, JSON.stringify(summary, null, 2) + '\n');
    console.log(`Summary written to ${out}: ${summary.tests.length} tests`);
    return;
  }
  if (!ciDir || !out) throw new Error('Usage: build-pages-bundle.ts --ci <dir> [--evidence <dir>] [--matrix <dir>] --out <dir>');
  const matrixDir = arg('matrix');

  const results = readJson<{ suites?: JsonSuite[] }>(path.join(ciDir, 'report-data/results.json'));
  if (!results) throw new Error(`No report-data/results.json in ${ciDir}`);
  const run = readJson<{ event: string; sha: string; runUrl: string; finishedAt: string }>(path.join(ciDir, 'report-data/run.json'));
  const ciRows = rowsFromJsonReport(results);
  const evidence = evidenceSection(arg('evidence'));
  const trace = rowsOf(readJson<unknown>(path.join(ciDir, 'report-data/traceability.json')));
  // Live runs first, then this CI run (offline checks).
  const traceHtml = trace ? genericTable(trace) : traceabilityTable([...evidence.rows, ...ciRows]);
  const matrix = matrixDir ? rowsOf(readJson<unknown>(path.join(matrixDir, 'kill-matrix.json'))) : undefined;
  const a11y = evidence.a11y ?? a11ySummary(ciRows);

  fs.rmSync(out, { recursive: true, force: true });
  fs.mkdirSync(out, { recursive: true });
  fs.cpSync(path.join(ciDir, 'playwright-report'), path.join(out, 'report'), { recursive: true });
  fs.writeFileSync(path.join(out, '.nojekyll'), '');

  const a11yHtml = a11y
    ? `<table><thead><tr><th>Screen state</th><th>axe rules failed</th></tr></thead><tbody>${a11y
        .map((s) => `<tr><td>${esc(s.state)}</td><td>${s.rules}</td></tr>`)
        .join('')}</tbody></table>`
    : '<p>Not run yet.</p>';
  const runLine = run
    ? `<a href="${esc(run.runUrl)}">CI run</a> on commit <code>${esc(run.sha.slice(0, 7))}</code>, triggered by ${esc(run.event)}, finished ${esc(run.finishedAt)}.`
    : 'Run details missing.';

  const html = `<!doctype html>
<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>AI course creation: test report</title>
<style>
  body{font:16px/1.5 system-ui,sans-serif;max-width:64rem;margin:2rem auto;padding:0 1rem;color:#1b1b1b}
  table{border-collapse:collapse;width:100%;margin:1rem 0}th,td{border:1px solid #ccc;padding:.4rem .6rem;text-align:left;vertical-align:top}
  th{background:#f3f3f3}.banner{padding:.8rem 1rem;border-left:4px solid #8a5a00;background:#fff6e0;margin:1rem 0}
  .tag{font-family:ui-monospace,monospace;background:#eee;padding:0 .3rem;border-radius:3px;white-space:nowrap}
  .muted{color:#555}a{color:#0b57d0}.passed{color:#116329}.failed{color:#a40e26}.flaky{color:#8a5a00}
</style></head><body>
<h1>AI course creation: test report</h1>

<h2>Live results</h2>
<p>Thinkific's sign-in sits behind a Cloudflare check that blocks GitHub-hosted runners before the login page loads.
The live and stubbed-AI lanes were therefore run outside GitHub Actions, as agreed with Thinkific's recruiting team.
Only a summary is published here: no screenshots, error output or account details.</p>
${evidence.html}

<h2>Accessibility (report only)</h2>
${a11yHtml}

<h2>This GitHub Actions run</h2>
<p>${runLine} GitHub Actions runs the checks that need no Thinkific sign-in.</p>
${laneTable(ciRows)}
<p><a href="report/index.html">Open the full Playwright report for this run</a></p>

<h2>Fault-injection kill matrix</h2>
${matrix ? genericTable(matrix) : '<p>Not run yet.</p>'}

<h2>Traceability</h2>
${traceHtml ?? '<p>No requirement ids recorded yet; see the traceability table in the README.</p>'}
</body></html>
`;
  fs.writeFileSync(path.join(out, 'index.html'), html);
  console.log(`Bundle written to ${out}: CI lanes ${[...laneCounts(ciRows).keys()].join(', ') || 'none'}; live runs ${evidence.html.split('<section').length - 1}`);
}

if (require.main === module) main();
