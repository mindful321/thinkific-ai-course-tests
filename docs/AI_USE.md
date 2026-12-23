# AI use

A plain account of who did what. Nothing here is invented: where something didn't happen, it says so.
Lines marked _(author to confirm)_ are left for the author to keep, change or remove.

## The author

- Set up the Thinkific school and completed onboarding.
- Provided the build plan ("build blueprint v2"), drafted with an AI model, which set the scope, the risks,
  the journeys and the order of work. The build followed it.
- Chose to let the AI assistant sign in to the test school to observe the real screens before any test was written.
- Asked for the GitHub sign-in to be proven or disproven before raising it with Thinkific.
- Created the GitHub repository and entered the password secret.
- Asked for the extra checks: credentials in URLs, API errors, boundary values, and whether address fields
  and date pickers applied.
- _(author to confirm)_ Reviewed the results and these documents before submission.

## The AI coding assistant

- Observed the live app and recorded every selector and request in `docs/DISCOVERY.md`.
- Wrote the framework, page objects, oracles and tests, ran them against the live school from a cloud
  container, investigated failures and fixed them.
- Recommended marking known bugs as expected failures (`test.fail()`) so the suite stays green until they're
  fixed. _(author to confirm)_
- Drafted these documents.
- A second assistant session wrote the GitHub Actions workflows, the leak scanner and the Pages bundle.

## What the plan proposed and what actually happened

- The plan proposed four specialised subagents (author, verifier, reviewer, runner). **That setup was not used.**
  The work was done by one assistant session for the framework and one for CI, coordinated by a third.
- The plan proposed a kill matrix of injected faults. **It was not built** (see README).
- Every pass or fail quoted in the README and `evidence/` comes from a real Playwright run whose output is saved
  there.

## How AI output was kept honest

- No selector was written from memory: each one was observed on the live app first and recorded in
  `docs/DISCOVERY.md`.
- Flaky tests were fixed from evidence (page snapshots, network logs, the drag-and-drop live region), not by
  adding waits or retries. Each fix is described in its commit message.
- Product findings were reproduced before being written down.
