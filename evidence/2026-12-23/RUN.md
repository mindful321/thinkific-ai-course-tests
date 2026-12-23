# Live run of 2026-12-23

- **What:** `npm run test:report`: the live and stubbed-AI lanes, without the tests tagged `@known-issue`.
  15 tests, 2 workers, Chromium.
- **Where:** a cloud container (Linux), not GitHub Actions. Thinkific's Cloudflare check blocks GitHub-hosted
  runners before the sign-in page loads. That was confirmed with one sign-in run, no attempt was made to get past
  it, and Thinkific's recruiting team agreed to running the live tests outside GitHub.
- **Result:** 15 passed in 4.7 minutes, none retried. The janitor found 0 leftover test courses afterwards.
- **Published here:** `summary.json` (title, lane, result, time, retries per test) and `run.json`. The full HTML
  report is kept out of the public repo because it shows the test school's address and admin screens.
- **Known-issue tests:** the four tests tagged `@known-issue` are expected failures for product issues shared
  privately. They ran green as expected failures in the full runs on 2026-12-22.
