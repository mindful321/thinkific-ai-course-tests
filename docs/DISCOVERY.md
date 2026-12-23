# Live discovery

Observed on 2026-12-22 against the candidate school, with Playwright 1.66.1 (Chromium 1243), headless, from a cloud container.
Passive observation only: page snapshots, `page.on('request'|'response')`, and one locally aborted request to see the failure UI.
No request was modified or replayed against Thinkific. Two discovery courses were created and both were deleted; no `e2e-` course remains.

Status key: **observed** (seen in the live app, evidence named) or **not observed** (not checked yet, with the reason).
Screenshots are kept out of the repository because they show the admin UI.

## Selector strategy (observed)

- The app exposes stable test ids on the **`data-qa`** attribute (not `data-testid`). Config sets `testIdAttribute: 'data-qa'`.
- The AI outline screen and the course list are in the top document. **The course builder (curriculum tree, lesson editor) is inside an iframe** `data-qa="canvas-course-iframe"`, whose `src` is `/hub/courses/<courseId>/chapters/<chapterId>/contents/<lessonId>?mode=fullscreen`.
- Accessible names are good throughout, so role locators are used where there is no test id.

## Feature

| Item | Status | Observation |
|---|---|---|
| Which builder | observed | Courses list (empty state) → button **"Create a course"** (with courses: **"New course"**, `create-product-modal-button`) → `/hub/courses/outline`, heading "Build a course curriculum". This is the new outline builder. The classic "AI Outline Generator" was not seen. |
| Name field | observed | textbox **"Course title"**, required, `ai-outline-name-input`. No `maxlength`. |
| Prompt field | observed | textbox **"Paste a curriculum or describe your course"**, required, `ai-outline-prompt-input` (textarea). No `maxlength`. |
| Build button | observed | **"Build curriculum"** `ai-outline-build-curriculum-button`; while running: "Building curriculum..." (disabled), status "Generating your outline…", skeleton `ai-outline-loading-skeleton-chapter`; after: **"Rebuild curriculum"**. |
| Create button | observed | **"Create course"** `ai-outline-create-button`. |
| From scratch | observed | **"Start from scratch"** `ai-outline-start-from-scratch`. |
| Empty input | observed | Buttons are never disabled. Clicking Build with both empty marks both fields `[invalid]` and shows alerts **"Course title is required."** and **"Curriculum description is required."** No request is sent. |
| Preview DOM | observed | `ai-outline-preview-tree` > `ai-outline-preview-chapter` (div; title is its first text line) > `ai-outline-preview-lesson` (li). Order is readable. Lesson types are not shown. Course title in `ai-outline-preview-course-title`. A feedback tile appears (`ai-outline-feedback-*`). |
| Output size | observed | 3 runs: 16, 12 and 15 chapters, then 10 after a rebuild. Sourdough run: 3 lessons in every chapter. Watercolor run (seen in the builder after create): 2 to 4 lessons per chapter. So lesson counts vary; bounds for the structure oracle: 1+ chapters, 1+ lessons each, upper bounds still to be set from more samples. |
| After create | observed | Redirects to `/manage/courses/<id>/chapters/<firstChapterId>/contents/<firstLessonId>`, header "Edit <name>". Curriculum is `navigation "Curriculum"` in the iframe. **Lesson bodies are empty** ("Build a lesson … Choose a content type"). The feature creates titles only, which settles the PDF's "content, structure, and materials" claim: structure only. |
| Other material | not observed | No landing page or other product was checked for. |
| Rename / add / delete / reorder | observed | Per node: buttons "Chapter actions for X" / "Lesson actions for X" open menus: lesson → Rename, Hide, Duplicate, Delete; chapter → Rename chapter, Add chapter below, Copy lesson from, Delete chapter. Rename shows an inline textbox ("New lesson name" / "New chapter name") + Save/Cancel; Enter saves. "Add lesson" (per chapter, `add-lesson-button`) → textbox "New lesson name" + Save. "Add chapter" `add-chapter-button` → "New chapter name". Delete lesson opens dialog "Delete lesson" with Cancel/Delete. **Every edit autosaves** (no Save button). |
| Lesson content | observed | Lesson link in the tree opens `/manage/courses/<id>/chapters/<cid>/contents/<lid>` (heading "Build a lesson", sidebar "Lesson actions sidebar" with Text, Video, Image, Quiz, PDF). "Text" sends `CreateLessonBlock {lessonId, blockContentType: PARAGRAPH}` and adds button "Text lesson block" with a TipTap textbox; typing autosaves `UpdateLessonBlock` with the editor document. |
| Keyboard reorder | observed | Drag handles are role button "Reorder lesson: X" / "Reorder chapter: X" (`course-tree-drag-handle`, roledescription "sortable"). Instructions: Space/Enter to pick up, arrows to move, Space/Enter to drop, Escape to cancel. Space, ArrowDown, Space moved a lesson down one place; live region said "Dropped X". |
| Delete course | observed | Header button "Course settings" → dialog "Settings" (textbox "Course Name", "Delete course", "Save settings"; note "Only courses with no enrollments can be deleted") → dialog "Delete course" ("Are you sure…") → "Delete course". Then redirects to `/manage/courses`. The old builder URL still loads the admin shell (what the iframe shows was not captured). |
| Course list | observed | `grid "Courses grid"`, one `row` per course named after it, heading level 2 = name, status text "Draft", menu button "Actions for <name>". Search: `searchbox "Search courses"` (`product-dashboard-search`). Empty state: heading "Courses. Build impactful…" + "Create a course". |
| Quiz generator | not observed | A "Quiz" block button exists in the lesson sidebar (`add-quiz-block-button`). Whether it offers AI generation was not checked. |
| Keyboard reorder | observed | Drag handle `course-tree-drag-handle` "Reorder lesson: <title>". Space picks up (aria-pressed="true"); live region `DndLiveRegion-*` announces "Moved to position N of M in chapter <chapter>" per arrow; Space drops ("Dropped <title>") and saves with `ReorderLesson`. Arrows sent before the previous announcement can be lost. |
| Rename course | observed | Settings dialog: fill "Course Name", "Save settings" sends `UpdateCourseSettings {id, patch: {name}}` on /api/graphql. The dialog stays open; "Discard changes" disappears once saved; close with "Close modal". |
| Name limits | observed | Outline screen: title and description have no maxlength or counter (300 and 20,000 characters typed fine); whitespace-only Build shows "Course title is required." and "Curriculum description is required." with no request. Settings "Course Name": a 255-character name is stored whole; empty is blocked before saving; accents and emoji round-trip. Mutation failures come back as `data.updateCourse.errors`. |

## Transport

| Item | Status | Observation |
|---|---|---|
| Generation | observed | GraphQL on `/private/graphql`. Mutation `CreatePromptExecution` (`promptName: "GenerateCourseOutline"`, template variables `course_name`, `course_description`) returns an id with status `IN_PROGRESS`; the client **polls** query `PromptExecution(id)` about every 2 s until `COMPLETED`. The outline is a JSON string in `response.text`: `{"chapters":[{"title":"…","lessons":["…"]}]}`. No SSE or WebSocket. Fixture: `tests/fixtures/ai/generate-course-outline.sourdough.json`. |
| Create | observed | `/private/graphql` mutation `CreateCourse` with `input: {name, chapters: [{title, lessons: [{title}]}]}` → `{course: {id}}`. The client sends the tree, so preview vs. created tree can be compared exactly. |
| Edits | observed | `UpdateCanvasLesson {lessonId, name}`, `CreateCanvasLesson {chapterId, lessonSettingsInput: {name}}`, `DeleteLesson {lessonId}`, `UpdateChapter {id, name}`, `ReorderLesson {lessonId, chapterId, newPosition}` (returns the whole curriculum). All return `userErrors: null` on success. Full bodies are kept locally for the behavioural mutants and are not committed until sanitised. |
| Delete course | observed | Mutation `DeleteCourse {id: <base64 "Course-<id>">}` → `{userErrors: null}`. |
| Builder reads | observed | Queries include `Course`, `CourseLessons`, `CourseBuilderCourses`, `Lesson` on `/api/graphql` and `/private/graphql`, plus per-lesson `GET /hub/courses/<id>/chapters/<cid>/contents/<lid>`. Which one feeds the tree is not yet pinned down (needed for S1/S2). |
| Server rendering | observed | Admin pages are client-rendered shells; the sign-in page is a server-rendered Rails form. |
| Service workers / WebSockets | observed | None seen on these pages (contexts ran with `serviceWorkers: 'block'`; no `websocket` event fired). |
| Latency | observed | Generation: 19.7 s (first), 7.9 s (rebuild). Two more runs not timed. Fewer than the 5 samples the checklist asks for. |
| Failure UI | observed | With `CreatePromptExecution` aborted locally: group **"Error": "We couldn't generate an outline. Please try again."** + button **"Retry"**. The prompt text was kept. |
| Regenerate | observed | Editing the prompt and clicking "Rebuild curriculum" replaced the preview (15 → 10 chapters, new titles). The course list stayed empty throughout preview and rebuild. |

## Account and session

| Item | Status | Observation |
|---|---|---|
| Login | observed | `/users/sign_in` on the school domain. Labels **"Email (required)"**, **"Password (required)"**, checkbox "Remember me", button **"Sign in"**; lands on `/manage`. A honeypot field "If you are a human, ignore this field" (`confirm-email`) must stay empty. |
| Challenge | observed | **Invisible reCAPTCHA** on the sign-in form (`www.google.com`, `www.gstatic.com`). With those hosts blocked the form answered "Invalid email or password." With them allowed, sign-in passed with no visible challenge. No MFA or email code. Login also touches `training.thinkific.com`. Cloudflare cookies (`cf_clearance`, `__cf_bm`) are set. Whether a GitHub-hosted runner passes is **unknown**. |
| Session lifetime | observed | `remember_user_token` 30 days, `_thinkific_session` session cookie, `graphql_token` short-lived (refreshed by the app). |
| Second login | observed | A second sign-in did **not** invalidate the first session; both stayed valid. 2 shards are safe. |
| Logout | not observed | Not tested. |
| Plan / caps / max courses | not observed | Billing banner "Please make sure your billing info is up to date"; no AI caps or course limits seen. |
| Personal data | observed | The account email is **not visible** on `/manage`, `/manage/courses` or the outline page, but it **is in the page HTML** and in cookie `__thinkific_store_email__`. The instructor's full name is visible on course cards. The leak scan must search for the email; screenshots need a mask on course cards. |
| Feature flags between sessions | not observed | Only one account; not compared. |
| Network hosts needed | observed | School domain, `www.thinkific.com`, `training.thinkific.com`, `assets.thinkific.com`, `cdn.thinkific.com`, `cdn-themes.thinkific.com`, `cdn-internal.thinkific.com` (admin app code), `cdnjs.cloudflare.com`, Google reCAPTCHA and fonts. Analytics hosts (Userpilot, GTM, Mixpanel, FullStory, New Relic, Maven chat) are not needed and are blocked in tests. |

## Accessibility

| Item | Status | Observation |
|---|---|---|
| Keyboard create flow | observed (partial) | Tab order on the outline screen: title → prompt → Build/Rebuild → Start from scratch → Create course → feedback buttons. All reachable. A full keyboard-only run was not done. |
| Landmark for axe | observed | The outline form sits directly in `main`; the builder is `main "Course Builder"` wrapping the iframe, whose own `main` holds the curriculum. Scans need `include` on `main` (and run inside the frame for the builder). |

## Added 2026-12-23: chapters, publishing, interruptions, phone layout

Observed on the live school before the tests were written.

- **Chapters.** "Add chapter" (bottom of the curriculum) and Chapter actions > "Add chapter below" both open an
  inline textbox "New chapter name"; Enter saves with `CreateChapter`. Chapter actions also offers "Rename
  chapter", "Copy lesson from" and "Delete chapter". Delete asks in a dialog "Delete chapter" and saves with
  `RemoveChapter`. Each chapter has a "Reorder chapter: <title>" handle; keyboard moves are announced in the same
  live region as lessons and saved with `ReorderChapter`.
- **Publishing.** The top bar's `data-qa="publish-action-menu"` (rendered twice, one copy hidden) opens a menu:
  "Publish now" and "Set to preorder" while in draft, "Set to preorder" and "Unpublish" once published.
  "Publish now" opens `data-qa="product-publish-modal"`; confirming sends `PublishCourseContent` and polls
  `CourseContentPublishJobStatus`, then shows "Your course is published" with the course link
  (`/courses/<slug>`). "Unpublish" asks in an "Unpublish course" dialog.
- **Public course page** (`/courses/<slug>`), logged out: a "Banner" region with the title as the level-1
  heading, and a "Course curriculum" region whose chapters are buttons that expand to list lessons, with
  "Show more" for long curricula and an "About this course" list that includes "N lessons". When not published,
  the page still loads but shows a placeholder curriculum and "0 lessons".
- **Preview** (`data-qa="preview-button-canvas"`) switches the builder iframe to a full-screen learner preview
  with "Close preview".
- **Create course** sends one `CreateCourse` mutation and returns the new id.
- **During generation:** refresh and Back abandon the build; no course is created. With the connection lost the
  page keeps waiting, and the build completes once it returns.
- **Phone sizes (Pixel 7, iPhone 15).** The curriculum is hidden behind "Toggle course navigation" in the lesson
  editor, "Course settings" moves into a "Menu", and the page heading reads "Edit <course name>".

## 2026-12-23 (later): failure answers, sessions, two tabs, publishing edits

- **Faking failure answers.** `fakeOperations()` in `src/fixtures/ai-stub.ts` answers chosen GraphQL operations
  on `/private/graphql` and `/api/graphql` inside the test browser and counts them. Nothing modified is sent to
  Thinkific. Generation is `CreatePromptExecution` then a polled `PromptExecution`; creating is `CreateCourse`.
- **Session end.** Clearing cookies in a copied context, then Build, shows the generation error region; the
  form keeps both fields.
- **Retitle after Build.** The name field stays editable after the preview appears.
- **Two tabs.** Each tab keeps its own copy of the tree until reload. A second tab is opened with
  `context.newPage()` so both share the session.
- **Lesson and chapter names.** Rename boxes: "New lesson name", "New chapter name". Empty or spaces closes the
  box and keeps the old name; 256 characters shows "255 characters max" inline.
- **Editing a published course.** The top bar shows a "Publish changes" button. Clicking it sends
  `PublishCourseContent` then polls `JobStatus`, and a status region reads "Successfully published changes".

## 2026-12-23 (hand testing): course name limit

- **Course settings, Course Name** has `maxlength=255` (course hub and builder). Typing stops at 255. Tests must type into it; `fill()` skips the limit. The AI outline title box has no
  `maxlength` but the server answers "Name is too long (maximum is 255 characters)" over 255.
- **Lesson and chapter rename boxes** have no `maxlength`: a 256th character is taken, and Enter shows
  "The lesson title must be 255 characters or less" (lesson) or "255 characters max" (chapter), staying in edit mode.
