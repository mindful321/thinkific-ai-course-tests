# Risks and how they were handled

| Risk | What happened | Handling |
|---|---|---|
| Credentials leaking into the public report | Not observed | Login runs in globalSetup, outside the reporter. Traces and video are off in CI. A leak scanner fails the upload on any credential, session cookie or auth header; its self-test plants one and expects a hit. Every live test also fails if the email or password appears in any URL (0 found across about 4,700 requests in one run). |
| Login blocked from CI | **Happened.** GitHub-hosted runners get Cloudflare's bot check (HTTP 403, "Just a moment...") instead of the login form. | Confirmed with a dedicated sign-in run, then stopped; no workaround attempted. Live results are run from a cloud container and labelled as such; Thinkific's recruiting team agreed to this. |
| Unpredictable AI output | Outlines differ every run | Tests assert structure and preview = saved = reloaded, never wording. Relevance is reported, not gated. |
| One shared account | Creating several blank courses at once was unreliable | Blank-course tests run one at a time under a Playwright lock; everything else stays parallel. A second login does not end the first session (observed). |
| Leftover test data | A slow test once stranded a course; the janitor then failed to delete it because it didn't set the `data-qa` test id attribute | Cleanup now has its own time budget, the janitor was fixed, and every run ends with a janitor check. |
| Load on Thinkific's AI | — | About 6 real generations per full run. Journeys that don't need the model use a blank course or a dated recording. |
| Flaky UI timing | Seen three times: lost keyboard moves during drag, a lost click while the builder opened a new lesson, a settings dialog that stays open after Save | Each fixed by waiting for an observed signal (the live-region announcement, the new lesson's page, the save response), not by sleeping. |
| Recorded AI response going stale | — | The fixture carries its recording date, shown in the report. |
| Trial account expiring before review | Confirmed active until after the interview | Evidence is frozen in `evidence/` with the run output and report. |
