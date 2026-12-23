# Live run of 2026-12-23

- **What:** every live project: Chromium (`live`, all 33 live tests), the stubbed-AI lane, and a smaller set on
  Firefox, WebKit (Safari's engine), an Android phone size (Pixel 7) and an iPhone size (iPhone 15).
  66 tests in all.
- **Where:** a cloud container (Linux), not GitHub Actions. Thinkific's Cloudflare check blocks GitHub-hosted
  runners before the sign-in page loads. That was confirmed with one sign-in run, no attempt was made to get past
  it, and Thinkific's recruiting team agreed to running the live tests outside GitHub.
- **Result:** 66 of 66 as expected in 21.2 minutes, none retried: 55 passed, and the 11 runs of tests tagged
  `@known-issue` failed as expected, each at the step that checks for the issue (not in setup). The janitor found 0 leftover test courses afterwards.
- **Published here:** `summary.json` (title, lane, result, time, retries per test) and `run.json`. The full HTML
  report is kept out of the public repo because it shows the test school's address and admin screens.
- **Known-issue tests:** expected failures for product issues shared privately. The summary lists them without
  their titles.
