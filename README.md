# Thinkific AI course creation: Playwright test suite

A Playwright + TypeScript UI test suite for Thinkific's AI course outline builder, built with page objects,
pure oracle functions and three lanes (offline, stubbed AI, live). It tests the journeys a course creator
depends on: generating an outline with AI, creating the course, editing it, and getting the same result back
after a reload. AI output can't be predicted, so the tests never check wording. They check structure, and that
what the preview showed is exactly what was saved and is still there in a fresh browser.

> **How the live tests were run.** Thinkific's Cloudflare protection blocks GitHub-hosted runners before the
> login page loads (HTTP 403, "Just a moment..."). This was confirmed with one dedicated sign-in run, and no
> attempt was made to get past it. The live tests were run from a cloud container instead, and the results in
> `evidence/` are labelled that way. Thinkific's recruiting team agreed to this approach. GitHub Actions still
> runs the type-check, lint, offline tests and leak scan, and publishes the report.

## Three ways to review this

1. **Read the results (2 minutes, nothing to install).** The [GitHub Pages report](https://mindful321.github.io/thinkific-ai-course-tests/) shows the latest CI run and a
   summary of the latest live run. That summary is in `evidence/2026-12-23/` (`summary.json`, and `RUN.md` for
   what was run, where, and the result). The full HTML report of the live run is kept out of the public repo
   because it shows the test school's address and admin screens.
2. **Run the offline lane (2 minutes, no account).** Unit tests of the oracles, the network watch and the leak
   scanner:
   ```bash
   npm ci
   npx playwright install chromium
   npm run test:offline
   ```
3. **Run the live lane (10 minutes, needs the test account).**
   ```bash
   cp .env.example .env    # fill in THINKIFIC_BASE_URL, THINKIFIC_EMAIL, THINKIFIC_PASSWORD
   npm run test:live       # live journeys
   npm run test:stubbed    # AI-failure journey and accessibility scans (generation comes from a recording)
   npm run janitor         # deletes any e2e- course a crashed run left behind (add -- --dry-run to list only)
   ```
   globalSetup signs in once outside the test runner and saves the session to the gitignored
   `playwright/.auth/state.json`, so the password never appears in a test, a step title or the report.

## Journeys

| # | Journey | Lane | How it's proven |
|---|---|---|---|
| 1 | Create a course with AI | live | The outline is well formed; the saved curriculum equals the preview, read in a new browser context |
| 2 | Update an AI-generated course: rename, add and delete a lesson, rename a chapter | live | After a reload in a new context, the tree equals the original with exactly those edits applied |
| 3 | Rebuild the outline before creating | live | The preview is replaced, and no course exists until Create |
| 4 | Input validation | live | Empty fields are rejected without calling the AI. One test is an expected failure for a known issue |
| 5 | AI failure | stubbed AI | An error is shown, the prompt is kept, nothing is created, and Retry works |
| 6 | Lesson content | live | Text typed into a lesson is still there after a reload |
| 7 | Reorder lessons with the keyboard | live | The new order persists after a reload |
| 8 | Delete a course | live | The course is gone from the list after a reload |
| 9 | Create a course using only the keyboard | live | Every control is reachable with Tab, and focus is visibly shown (compared pixel by pixel) |
| 10 | Create from scratch, the non-AI control | live | A blank course with one placeholder chapter and lesson |
| 11 | Double-click "Create course" | live | Exactly one create request is sent and one course exists |
| 12 | Interrupt the AI while it builds: refresh, Back, lost connection | live | No course is created behind the user's back; the form works again; offline, the build finishes once the connection returns |
| 13 | Publish, then unpublish | live | A logged-out visitor sees exactly the built title and curriculum; after unpublishing the curriculum is gone. One test is an expected failure for a known issue |
| 14 | Chapters: add, add below, reorder by keyboard, delete | live | The order persists after a reload, and deleting a chapter removes its lessons |
| 15 | Code-like text in the title, description and a lesson name | live | Nothing runs (harmless markers only set a flag), no browser dialog opens, and the text is shown as text or with the markup removed |
| 16 | Bad answers from the AI service: rate limit, server error, a status check that keeps failing, malformed, empty and huge outlines, markup in titles, a slow reply, a failed create | stubbed AI | The user sees an error or a usable preview, keeps their input, and nothing is created twice. Three tests are expected failures for known issues |
| 17 | The session ends mid-task | live | The input is kept, an error is shown and no course is created |
| 18 | Edit the title after Build, then Create | live | The course gets the title shown on screen. Expected failure for a known issue |
| 19 | Two tabs on the same course | live | A rename conflict saves one of the two names, never a mix. Adding a lesson to a chapter deleted in the other tab tells the user it failed and adds nothing |
| 20 | Lesson and chapter names: empty, spaces, 255 and 256 characters | live | Empty keeps the old name, 255 saves whole, 256 is refused with a message, checked after a reload |
| 21 | Edit a published course | live | Visitors keep seeing the published version until "Publish changes", then see the edit |
| 22 | Hostile and unusual prompts: prompt injection, French, "200 chapters" | live | The outline stays well formed with no raw JSON or markup; language and chapter count are reported |
| – | Course name boundaries: 255 and 256 characters, empty, spaces, accents and emoji | live | Names are typed key by key, so the box's own 255-character limit applies as it does for a person. Two of these track known issues |
| – | Description of 20,000 characters | live | Still builds a well-formed outline |
| – | Accessibility scans of three screens | stubbed AI | Report only: axe results attached, never fails |
| – | Sign-in smoke | live | The saved session opens the admin |

**Other browsers and phone sizes.** Sign-in, journeys 1, 2 and 4 also run on Firefox and WebKit (Safari's
engine). Sign-in, journeys 1 and 4 run at an Android phone size (Pixel 7) and an iPhone size (iPhone 15).

**Every live test also runs two passive network checks.** It fails if the account email or password appears
in any URL the browser requests, and it attaches any API error (HTTP errors, GraphQL errors, failed mutation
results) to the report.

**Each test cleans up.** Every course is named `e2e-<run>-<shard>-<worker>-<journey>` and deleted after the test
in its own browser context, pass or fail.

## Kill matrix

Not built. The plan was to inject faults in the browser (a lost save, a silent delete) and show that the named
oracle step catches each one. It was cut for time, in the order the build plan set. `npm run kill-matrix`
says so rather than reporting anything.

## Traceability

Each test carries a requirement id as an annotation, shown in the HTML report.

| Requirement | Spec |
|---|---|
| REQ-AUTH-1 | tests/live/sign-in |
| REQ-CREATE-AI | tests/live/create-course-ai |
| REQ-UPDATE-OUTLINE | tests/live/update-course |
| REQ-REGENERATE | tests/live/regenerate-outline |
| REQ-VALIDATION | tests/live/input-validation |
| REQ-AI-FAILURE | tests/stubbed/ai-failure |
| REQ-LESSON-CONTENT, REQ-REORDER, REQ-DELETE, REQ-SCRATCH | tests/live/manage-course |
| REQ-KEYBOARD-CREATE | tests/live/keyboard-create |
| REQ-NAME-BOUNDARY | tests/live/course-name-boundaries |
| REQ-DESCRIPTION-BOUNDARY | tests/live/description-boundaries |
| REQ-CREATE-ONCE, REQ-INTERRUPT | tests/live/interruptions |
| REQ-PUBLISH | tests/live/publishing |
| REQ-CHAPTERS | tests/live/chapters |
| REQ-TEXT-SAFE | tests/live/script-text |
| REQ-AI-ROBUST | tests/stubbed/ai-bad-responses, tests/live/hostile-prompts |
| REQ-SESSION, REQ-CONCURRENT, REQ-NAME-BOUNDARY (lessons, chapters), REQ-PUBLISH (edits) | tests/live/robustness |

## Decisions and trade-offs

- **"Update a course" means editing the AI-generated outline (journey 2) plus one content edit (journey 6).**
  The AI only creates chapter and lesson titles; lesson bodies start empty.
- **Persistence is read back in a new browser context after a reload**, so nothing cached in the page can make
  a lost save look saved. It's still the same UI that saved, which is a stated limit.
- **AI output is never compared to fixed text.** Structure invariants gate; prompt relevance is reported only.
- **Three lanes, each its own Playwright project**, so a stubbed pass is never counted as a live pass. Only the
  generation response is stubbed, from a dated recording in `tests/fixtures/ai/`.
- **Text is entered the way a person enters it.** Where a box has a length limit, the text is typed key by key,
  because `fill()` sets the value directly and skips `maxlength`. Long text goes in with `fill()` (like a paste)
  only where the box has no limit, and the page object checks that.
- **Selectors come from observation.** Every locator traces to an entry in `docs/DISCOVERY.md`. The app's test
  ids are on `data-qa`, so `testIdAttribute` is set to that.
- **Retries cover infrastructure errors only** (crashes, network resets). A failed assertion is never retried.
- **Known product issues are expected failures (`test.fail()`)** tagged `@known-issue` with an issue id, so the suite stays green while the bug
  exists and turns red when it's fixed, prompting removal. An expected failure would also count as "as expected" if
  its setup broke, so after each run the failing step is checked: every one fails inside its `ORACLE:` step.
- **Blank courses run one at a time** under a Playwright lock, because creating several at once on one shared account was unreliable.
  The rest of the suite runs in parallel.
- **Failure answers from the AI service are faked in our own browser, never sent to Thinkific.** Rate limits,
  server errors, slow and malformed replies are tested by answering the page's own GraphQL calls with a
  `page.route()` stub, so no extra or unusual traffic reaches the live service.
- **About 15 real AI generations for the Chromium suite, and 2 more per other browser or phone size**, to keep load on Thinkific's model low. Journeys that don't need
  the model start from scratch or use the recording.
- **CI:** GitHub Actions runs type-check, lint, the offline lane and the leak scan, and publishes the HTML report
  to GitHub Pages. Traces and video are off in CI, and the leak scan blocks any upload that contains a credential
  or session cookie.

## Known limitations

- **The live lane can't run on GitHub-hosted runners.** Thinkific's Cloudflare protection answers them with a
  bot check (HTTP 403, "Just a moment...") before the login form loads. This was confirmed with a dedicated
  sign-in run and not worked around. Live results in `evidence/` were run from a cloud container and are labelled
  that way, an approach Thinkific's recruiting team agreed to.
- One shared test account for every worker and run.
- No API token, so setup and teardown go through the UI.
- The full suite runs on Chromium. Firefox, WebKit and phone sizes run a smaller set. Editing a course at phone
  size uses a different layout (the curriculum sits behind a menu button) that the page objects don't cover yet.
- Publishing is checked from a logged-out visitor's view of the course page. Checking what an enrolled learner
  sees inside the course would need a second, learner account.
- Real Safari and real phones weren't used: WebKit and device emulation in Playwright stand in for them.
- The accessibility scans are automated checks of three screens, not an audit.
- Address fields and date pickers aren't part of the AI course flow, so they aren't tested. The nearest date
  input is the drip schedule in course settings, outside this assignment's scope.

## Product issues

Likely product issues found while testing were shared privately with Thinkific. Eight tests are tagged
`@known-issue`: seven are expected failures that will turn red once the issue is fixed, and one records the
behaviour without failing. Their titles are left out of the public report.

## AI use

See `docs/AI_USE.md`.

## Layout

```
config/          env.ts (validated, no secret defaults), network.ts (blocked analytics hosts)
src/pages/       page objects: OutlineBuilderPage, CourseBuilderPage, CoursesListPage, CourseLandingPage
src/oracles/     pure functions: tree diff, edit application, structure invariants, relevance
src/fixtures/    oracle() steps, freshPage, cleanup, network watch, AI stub, axe helper
scripts/         global-setup-auth, janitor, leak-scan, build-pages-bundle, kill-matrix (placeholder)
tests/offline/   unit tests and self-tests
tests/stubbed/   stubbed-AI lane
tests/live/      live lane
docs/            DISCOVERY, RISKS, AI_USE
evidence/        frozen results from named runs
```

## Time spent

About 3 days.
