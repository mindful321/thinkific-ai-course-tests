import { BrowserContext, Request, Response, TestInfo } from '@playwright/test';
import { env } from '../../config/env';
import { isBlockedHost } from '../../config/network';

/**
 * Watches every request a test's browser contexts make. Passive only: it reads traffic and never
 * changes or sends anything. Two checks:
 * - credentials-in-urls (gates): the account email or password must never appear in any URL,
 *   raw or URL-encoded, on any host. Secrets in URLs end up in logs, history and Referer headers.
 * - api-errors (report only): GraphQL responses with HTTP >= 400, a top-level `errors` array or a
 *   non-empty `userErrors`, and requests that failed in the network. These belong to Thinkific, so
 *   they are attached to the report for triage instead of failing the journey.
 */
export interface NetworkFinding {
  kind: 'credential-in-url' | 'http-error' | 'graphql-errors' | 'user-errors' | 'request-failed';
  operation?: string;
  url: string;
  detail: string;
}

export function secretsToFind(values: [string, string | undefined][] = [['email', env.email], ['password', env.password]]): { label: string; variants: string[] }[] {
  const out: { label: string; variants: string[] }[] = [];
  for (const [label, value] of values) {
    if (!value) continue;
    out.push({ label, variants: [...new Set([value, encodeURIComponent(value), encodeURIComponent(value).replace(/%20/g, '+'), new URLSearchParams({ v: value }).toString().slice(2)])] });
  }
  return out;
}

/** Replaces any credential in a string before it goes in the report. */
export function redact(text: string, secrets = secretsToFind()): string {
  let result = text;
  for (const s of secrets) for (const v of s.variants) result = result.split(v).join(`<${s.label}>`);
  return result;
}

function operationOf(request: Request): string | undefined {
  return /"operationName":"(\w+)"/.exec(request.postData() ?? '')?.[1];
}

/** Collects `userErrors` arrays that are non-empty anywhere in a GraphQL payload. */
export function findUserErrors(value: unknown, path = '$'): string[] {
  if (Array.isArray(value)) return value.flatMap((v, i) => findUserErrors(v, `${path}[${i}]`));
  if (value && typeof value === 'object') {
    return Object.entries(value).flatMap(([k, v]) =>
      // Mutation payloads carry failures as `userErrors`, or as `errors` inside data (observed on
      // UpdateCourseSettings as data.updateCourse.errors).
      (k === 'userErrors' || (k === 'errors' && path !== '$')) && Array.isArray(v) && v.length
        ? [`${path}.${k}: ${JSON.stringify(v).slice(0, 300)}`]
        : findUserErrors(v, `${path}.${k}`),
    );
  }
  return [];
}

export class NetworkWatch {
  readonly findings: NetworkFinding[] = [];
  private pending: Promise<void>[] = [];
  urlsChecked = 0;
  private readonly injected = new Set<string>();

  /** Marks an operation whose failure the test injects itself, so it isn't reported as Thinkific's. */
  expectInjectedFailure(operation: string): void {
    this.injected.add(operation);
  }

  /** `secrets` defaults to the account's email and password; the self-test passes planted ones. */
  constructor(private readonly secrets = secretsToFind()) {}

  attach(context: BrowserContext): void {
    context.on('request', (r) => this.onRequest(r));
    context.on('response', (r) => this.pending.push(this.onResponse(r)));
    context.on('requestfailed', (r) => this.onFailed(r));
  }

  private onRequest(request: Request): void {
    this.urlsChecked++;
    const url = request.url();
    for (const s of this.secrets) {
      if (s.variants.some((v) => url.includes(v))) {
        this.findings.push({ kind: 'credential-in-url', url: redact(url, this.secrets).slice(0, 300), detail: `${s.label} found in a ${request.method()} URL` });
      }
    }
  }

  private async onResponse(response: Response): Promise<void> {
    const request = response.request();
    if (!/\/graphql/.test(request.url())) return;
    const base = { operation: operationOf(request), url: request.url() };
    if (response.status() >= 400) {
      this.findings.push({ ...base, kind: 'http-error', detail: `HTTP ${response.status()}` });
      return;
    }
    let body: unknown;
    try {
      body = await response.json();
    } catch {
      return; // body gone (page closed) or not JSON
    }
    const payloads = Array.isArray(body) ? body : [body];
    for (const p of payloads as { errors?: { message?: string }[] }[]) {
      if (p?.errors?.length) {
        this.findings.push({ ...base, kind: 'graphql-errors', detail: redact(p.errors.map((e) => e.message).join(' | '), this.secrets).slice(0, 300) });
      }
    }
    for (const u of findUserErrors(body)) this.findings.push({ ...base, kind: 'user-errors', detail: redact(u, this.secrets) });
  }

  private onFailed(request: Request): void {
    if (isBlockedHost(new URL(request.url()))) return; // aborted on purpose (analytics)
    const failure = request.failure()?.errorText ?? 'unknown';
    // Navigations away from a page cancel its in-flight requests; that is not an API error.
    if (/ERR_ABORTED|NS_BINDING_ABORTED|cancelled/i.test(failure)) return;
    if (!/\/graphql|\/api\//.test(request.url())) return;
    const operation = operationOf(request);
    if (operation && this.injected.has(operation)) return;
    this.findings.push({ kind: 'request-failed', operation, url: request.url(), detail: failure });
  }

  async settle(): Promise<void> {
    await Promise.allSettled(this.pending);
  }

  /** Attaches the findings to the report. Returns the credential leaks, which the caller fails on. */
  async report(testInfo: TestInfo): Promise<NetworkFinding[]> {
    await this.settle();
    const api = this.findings.filter((f) => f.kind !== 'credential-in-url');
    const leaks = this.findings.filter((f) => f.kind === 'credential-in-url');
    if (this.urlsChecked) testInfo.annotations.push({ type: 'urls-checked-for-credentials', description: `${this.urlsChecked} URLs, ${leaks.length} with credentials` });
    if (api.length) {
      testInfo.annotations.push({ type: 'api-errors', description: api.map((f) => `${f.kind} ${f.operation ?? ''}: ${f.detail}`).join('\n').slice(0, 2000) });
      await testInfo.attach('api-errors.json', { body: JSON.stringify(api, null, 2), contentType: 'application/json' });
    }
    return leaks;
  }
}
