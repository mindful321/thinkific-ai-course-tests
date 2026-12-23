import { test, expect } from '@playwright/test';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { scan, secretNeedles, HEADER_NEEDLES } from '../../scripts/leak-scan';
import { zip } from './zip-helper';

// Fake values only. Nothing here is a real credential.
const FAKE = {
  THINKIFIC_EMAIL: 'planted.reviewer@example.test',
  THINKIFIC_PASSWORD: 'PlantedFakePassw0rd!',
  THINKIFIC_BASE_URL: 'https://planted-school-0000.example.test',
};
const FAKE_COOKIE = 'fake-session-cookie-0123456789abcdef';

test.describe('leak scanner self-test', { tag: ['@offline'] }, () => {
  let dir: string;
  let stateFile: string;

  test.beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'leak-scan-'));
    stateFile = path.join(dir, 'state.json');
    fs.writeFileSync(stateFile, JSON.stringify({ cookies: [{ name: 'sid', value: FAKE_COOKIE }, { name: 'x', value: '1' }] }));
  });

  test.afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

  const needles = () => [...HEADER_NEEDLES, ...secretNeedles(FAKE, stateFile)];
  const report = () => path.join(dir, 'report');

  test('clean report passes', async () => {
    fs.mkdirSync(report());
    fs.writeFileSync(path.join(report(), 'index.html'), '<html>course e2e-123 created</html>');
    const result = scan([report()], needles());
    expect(result.files).toBe(1);
    expect(result.hits).toEqual([]);
    expect(result.errors).toEqual([]);
  });

  test('catches a planted password in a plain file', async () => {
    fs.mkdirSync(report());
    fs.writeFileSync(path.join(report(), 'step.txt'), `fill("${FAKE.THINKIFIC_PASSWORD}")`);
    const labels = scan([report()], needles()).hits.map((h) => h.label);
    expect(labels).toContain('password');
  });

  test('catches secrets inside a zip inside a zip', async () => {
    fs.mkdirSync(report());
    const trace = zip({
      'trace.network': JSON.stringify({ headers: [{ name: 'Cookie', value: `sid=${FAKE_COOKIE}` }] }),
      'trace.trace': `user ${encodeURIComponent(FAKE.THINKIFIC_EMAIL)}`,
    });
    fs.writeFileSync(path.join(report(), 'report-1.zip'), zip({ 'report.jsonl': '{}', 'resources/abc.zip': trace }));

    const hits = scan([report()], needles()).hits;
    const labels = hits.map((h) => h.label);
    expect(labels).toContain('cookie #1');
    expect(labels).toContain('recorded-auth-header');
    expect(labels).toContain('email (url-encoded)');
    expect(hits.every((h) => h.file.includes('report-1.zip!/resources/abc.zip!/'))).toBe(true);
  });

  test('catches secrets in the base64 zip an HTML report embeds', async () => {
    fs.mkdirSync(report());
    const data = zip({ 'report.json': '{}', 'abc.json': JSON.stringify({ error: `at https://planted-school-0000.example.test/manage` }) });
    fs.writeFileSync(
      path.join(report(), 'index.html'),
      `<template id="playwrightReportBase64">data:application/zip;base64,${data.toString('base64')}</template>`,
    );
    const hits = scan([report()], needles()).hits;
    expect(hits.map((h) => h.label)).toContain('school host');
    expect(hits[0].file).toContain('index.html!/embedded-1.zip!/abc.json');
  });

  test('catches the school host in a page', async () => {
    fs.mkdirSync(report());
    fs.writeFileSync(path.join(report(), 'index.html'), 'Received: "https://planted-school-0000.example.test/manage/courses/1"');
    const labels = scan([report()], needles()).hits.map((h) => h.label);
    expect(labels).toContain('school host');
  });

  test('catches auth headers without knowing the account', async () => {
    fs.mkdirSync(report());
    fs.writeFileSync(path.join(report(), 'log.txt'), 'Authorization: Bearer abcdefghijklmnop\nset-cookie: sid=abcdefghijkl; Path=/');
    const labels = scan([report()], HEADER_NEEDLES).hits.map((h) => h.label);
    expect(labels).toEqual(expect.arrayContaining(['authorization-header', 'set-cookie-header']));
  });

  test('short cookie values are ignored to avoid false alarms', async () => {
    expect(secretNeedles({}, stateFile).map((n) => n.label)).toEqual(['cookie #1']);
  });

  test('an unreadable archive fails the scan', async () => {
    fs.mkdirSync(report());
    fs.writeFileSync(path.join(report(), 'broken.zip'), Buffer.from([0x50, 0x4b, 0x03, 0x04, 0, 0]));
    expect(scan([report()], needles()).errors).toHaveLength(1);
  });
});
