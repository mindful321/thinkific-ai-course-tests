/**
 * Leak scan: fails the job if a credential, session cookie or auth header appears in
 * anything we are about to upload or publish.
 *
 * Usage: tsx scripts/leak-scan.ts [dir ...]   (default: playwright-report blob-report)
 *
 * - Walks every file under the given directories and opens every .zip it finds,
 *   including zips inside zips (blob reports and traces are zips) and base64 zips embedded
 *   in a file (the HTML report keeps its data that way).
 * - Looks for: THINKIFIC_PASSWORD, THINKIFIC_EMAIL (plain, URL-encoded, base64), the THINKIFIC_BASE_URL host,
 *   every cookie value in playwright/.auth/state.json, and Authorization / Set-Cookie headers.
 * - Prints file names and hit counts only, never the matched text. Exits 1 on any hit.
 *
 * Self-test: tests/offline/leak-scan.spec.ts plants a fake secret and expects a hit.
 */
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';

export type Needle = { label: string; test: (text: string) => number };
export type Hit = { file: string; label: string; count: number };

const DEFAULT_STATE_FILE = path.resolve('playwright/.auth/state.json');
const MIN_COOKIE_LENGTH = 8; // shorter values (e.g. "1", "true") would match everywhere

function literal(label: string, value: string): Needle {
  return {
    label,
    test: (text) => {
      let count = 0;
      for (let i = text.indexOf(value); i !== -1; i = text.indexOf(value, i + value.length)) count++;
      return count;
    },
  };
}

function pattern(label: string, re: RegExp): Needle {
  const global = new RegExp(re.source, re.flags.includes('g') ? re.flags : re.flags + 'g');
  return { label, test: (text) => text.match(global)?.length ?? 0 };
}

/** Header patterns that should never reach a report, whatever the account. */
export const HEADER_NEEDLES: Needle[] = [
  pattern('authorization-header', /authorization["']?\s*[:=]\s*["']?(bearer|basic|token)\s+[A-Za-z0-9._~+/=-]{8,}/i),
  // Recorded headers as name/value pairs, as traces and HAR files store them.
  pattern('recorded-auth-header', /"name"\s*:\s*"(set-cookie|cookie|authorization)"\s*,\s*"value"\s*:\s*"[^"]{8,}/i),
  pattern('set-cookie-header', /set-cookie:\s*[^=\s;]+=[^;\s]{8,}/i),
];

export function secretNeedles(env: NodeJS.ProcessEnv, stateFile = DEFAULT_STATE_FILE): Needle[] {
  const needles: Needle[] = [];
  const add = (label: string, value: string | undefined) => {
    if (!value) return;
    needles.push(literal(label, value));
    needles.push(literal(`${label} (url-encoded)`, encodeURIComponent(value)));
    needles.push(literal(`${label} (base64)`, Buffer.from(value).toString('base64')));
  };
  add('password', env.THINKIFIC_PASSWORD);
  add('email', env.THINKIFIC_EMAIL);
  // The school's address names the account holder, so it stays out of anything public too.
  if (env.THINKIFIC_BASE_URL) {
    try {
      needles.push(literal('school host', new URL(env.THINKIFIC_BASE_URL).hostname));
    } catch {
      needles.push(literal('school url', env.THINKIFIC_BASE_URL));
    }
  }

  if (fs.existsSync(stateFile)) {
    const state = JSON.parse(fs.readFileSync(stateFile, 'utf8')) as { cookies?: { value: string }[] };
    const values = new Set((state.cookies ?? []).map((c) => c.value).filter((v) => v.length >= MIN_COOKIE_LENGTH));
    let n = 0;
    for (const v of values) needles.push(literal(`cookie #${++n}`, v));
  }
  return needles;
}

/** Minimal zip reader (central directory, stored + deflate), so the scan needs no dependency. */
export function unzip(buf: Buffer): { name: string; data: Buffer }[] {
  let eocd = -1;
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 22 - 0xffff); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('not a zip (no end of central directory)');
  const entries = buf.readUInt16LE(eocd + 10);
  let p = buf.readUInt32LE(eocd + 16);
  const out: { name: string; data: Buffer }[] = [];
  for (let e = 0; e < entries; e++) {
    if (buf.readUInt32LE(p) !== 0x02014b50) throw new Error('bad central directory entry');
    const method = buf.readUInt16LE(p + 10);
    const compSize = buf.readUInt32LE(p + 20);
    const nameLen = buf.readUInt16LE(p + 28);
    const extraLen = buf.readUInt16LE(p + 30);
    const commentLen = buf.readUInt16LE(p + 32);
    const localOffset = buf.readUInt32LE(p + 42);
    const name = buf.toString('utf8', p + 46, p + 46 + nameLen);
    p += 46 + nameLen + extraLen + commentLen;
    if (name.endsWith('/')) continue;
    const lh = localOffset;
    const start = lh + 30 + buf.readUInt16LE(lh + 26) + buf.readUInt16LE(lh + 28);
    const raw = buf.subarray(start, start + compSize);
    if (method === 0) out.push({ name, data: raw });
    else if (method === 8) out.push({ name, data: zlib.inflateRawSync(raw) });
    else throw new Error(`unsupported zip method ${method} in ${name}`);
  }
  return out;
}

function isZip(buf: Buffer) {
  return buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50;
}

function scanBuffer(name: string, buf: Buffer, needles: Needle[], hits: Hit[], errors: string[]) {
  if (isZip(buf)) {
    try {
      for (const entry of unzip(buf)) scanBuffer(`${name}!/${entry.name}`, entry.data, needles, hits, errors);
    } catch (err) {
      // An archive we can't open is an archive we can't vouch for.
      errors.push(`${name}: ${(err as Error).message}`);
    }
    return;
  }
  const text = buf.toString('latin1');
  for (const n of needles) {
    const count = n.test(text);
    if (count > 0) hits.push({ file: name, label: n.label, count });
  }
  // Playwright's HTML report embeds its test data as a base64 zip inside index.html.
  let i = 0;
  for (const m of text.matchAll(/data:application\/(?:zip|octet-stream);base64,([A-Za-z0-9+/=]+)/g)) {
    scanBuffer(`${name}!/embedded-${++i}.zip`, Buffer.from(m[1], 'base64'), needles, hits, errors);
  }
}

function walk(dir: string): string[] {
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((d) => {
    const full = path.join(dir, d.name);
    return d.isDirectory() ? walk(full) : d.isFile() ? [full] : [];
  });
}

export function scan(dirs: string[], needles: Needle[]) {
  const hits: Hit[] = [];
  const errors: string[] = [];
  let files = 0;
  for (const dir of dirs) {
    for (const file of walk(dir)) {
      files++;
      scanBuffer(file, fs.readFileSync(file), needles, hits, errors);
    }
  }
  return { files, hits, errors };
}

function main() {
  const dirs = process.argv.slice(2);
  const targets = dirs.length ? dirs : ['playwright-report', 'blob-report'];
  const needles = [...HEADER_NEEDLES, ...secretNeedles(process.env)];
  const secretCount = needles.length - HEADER_NEEDLES.length;

  if (!process.env.THINKIFIC_PASSWORD && !process.env.THINKIFIC_EMAIL && !process.env.THINKIFIC_BASE_URL) {
    console.log('leak-scan: no THINKIFIC_* values in env; scanning header patterns and cookies only');
  }
  const { files, hits, errors } = scan(targets, needles);
  console.log(`leak-scan: ${files} files in ${targets.join(', ')}; ${secretCount} secret needles, ${HEADER_NEEDLES.length} header patterns`);

  for (const h of hits) console.log(`  LEAK ${h.label} x${h.count} in ${h.file}`);
  for (const e of errors) console.log(`  UNREADABLE ${e}`);
  if (hits.length || errors.length) {
    console.log(`leak-scan: FAILED (${hits.length} hits, ${errors.length} unreadable archives)`);
    process.exit(1);
  }
  if (files === 0) console.log('leak-scan: warning, nothing to scan');
  console.log('leak-scan: clean');
}

if (require.main === module) main();
