# P2-T04 — Instructor Course Authoring & Curriculum Builder (BUG-024)

- **Phase:** 2 — High Priority Bug Resolution
- **Task ID:** P2-T04
- **Bug ID:** BUG-024
- **Priority:** P1 — High
- **Branch / HEAD:** `feat/nexorium-platform-v1` @ `5623f4087a1ccd3fb2e5148e24cb954eb1c387a2`
- **Status:** **LOCALLY RESOLVED — Staging verification pending**
- **Production Readiness:** NOT READY / Production deployment NOT AUTHORIZED

## 1. Root Cause Confirmed

Backend APIs for course creation (`POST /api/v1/courses`), syllabus retrieval (`GET /api/v1/courses/:slugOrId`), course metadata/publication updates (`PATCH /api/v1/courses/:courseId`), module creation (`POST /api/v1/courses/:courseId/modules`), and lesson creation (`POST /api/v1/courses/:courseId/modules/:moduleId/lessons`) already existed. However, `InstructorCoursesWorkspace.tsx` exposed only a bare course-creation form (hardcoding `status: "published"`) and lacked any curriculum builder, module creation UI, lesson creation UI, Mux playback ID validation, or draft/publish controls.

## 2. Files Modified & Created

### Modified
- `src/modules/courses/schemas/courses.schema.ts` — Added `.superRefine(...)` validation to `createLessonSchema`: `video` lessons require a non-empty `muxPlaybackId` and reject raw URLs / `?token=` / `.m3u8` strings so temporary signed URLs are never persisted as lesson content.
- `src/modules/courses/components/InstructorCoursesWorkspace.tsx` — Added `level` and initial `status` (`draft` default vs `published`) to course creation, formatted pricing/status badges (`Free` / `₹...`), empty-courses state, and clean per-course **`Manage Curriculum`** / **`Manage Assignments`** toggles (`key={c.id}` resets state across course switches).
- `docs/remediation/ISSUE_TRACKER.md` — Added `BUG-024 / P2-T04` while preserving all Phase 1 and Phase 2 pending follow-ups.

### Created
- `src/modules/courses/components/InstructorCurriculumPanel.tsx` — Modular curriculum builder featuring summary badges (modules, lessons, publication status), `Publish Course` / `Move to Draft` toggle, expandable/collapsible module sections sorted by `sortOrder`, module creation form, inline type-specific lesson creation form (`video` with protected-by-default Mux playback ID guidance, `article`/`resource` with Markdown notes, duration, preview toggle), stale-request protection (`requestSeqRef`), loading/error/retry states, and unsaved input preservation.
- `src/modules/courses/__tests__/course-authoring.test.ts` — 4 unit tests covering schemas (including URL/token rejection), ownership/role enforcement, cross-course module rejection, draft visibility, and protected syllabus retrieval.
- `src/modules/courses/__tests__/courses.db.test.ts` — 1 real PostgreSQL 16 integration test executing `courses.service.ts` over a PostgreSQL-backed `CoursesRepository` (ordered module/lesson persistence, draft hiding, publication, enrollment & `lesson_progress` preservation).
- `tests/e2e/course-authoring.spec.ts` — 5 Playwright responsive tests (`360px`, `375px`, `768px`, `1024px`, `1440px`) capturing screenshots under `docs/remediation/phase-2/evidence/P2-T04/`.
- `docs/remediation/phase-2/P2-T04-test-evidence.csv` — Individual TC-001..TC-050 evidence matrix.

Zero new database migrations were required.

## 3. Verification Results

| Check | Result | Exit Code |
| :--- | :--- | :--- |
| `npm run typecheck` | Passed | `0` |
| `npm run lint` | Passed | `0` |
| `npm test` (DB env unset) | `37 passed \| 5 skipped (42)` files; `214 passed \| 46 skipped (260)` tests | `0` |
| Clean `npm run build` (after removing `.next`) | Passed; `62/62` static pages generated | `0` |
| `npm run test:e2e` | `37 passed (49.6s)`, natural exit, `LISTENING_3000=0` | `0` |
| Disposable PostgreSQL 16 DB suite (10 migrations) | `5 passed (5)` files; `46 passed (46)` tests (`40` payment + `5` assessment + `1` course authoring) in `57.41s`; cluster stopped & deleted | `0` |

**Total unique passing tests:** **`297`** (`214` regular + `46` real PG DB + `37` Playwright E2E; baseline was `287`, `+10` new tests). Skipped DB tests in `npm test` are not double-counted.

## 4. Visual Evidence

Visually inspected sanitized screenshots under `docs/remediation/phase-2/evidence/P2-T04/`:
- `course-authoring-360.png` — clean mobile stacking, `intermediate` / `₹1,999` / `published` badges, expandable module hierarchy, `video` / `6 min` / `Protected` lesson badge, zero horizontal overflow.
- `course-authoring-1440.png` — crisp light-themed desktop Instructor Studio layout with zero clipping.

## 5. Remaining Limitations & Preserved Follow-Ups

- Direct Mux video upload, module/lesson editing & drag-and-drop reordering APIs, and destructive deletion remain out of scope (tracked as future enhancements; current API supports creation & deterministic `sort_order` listing).
- Live staging verification with real Supabase Auth, Supabase Storage, and Mux assets remains pending.
- All Phase 1 (`P1-T01-CI`, `EXT-RZP-1/2`, `EXT-DB-1/2`, `EXT-MUX-1/2`, `EXT-PROD-1`, `BUG-022`, `BUG-007-GAP-1..3`), P2-T01, P2-T02, P2-T03, and P2-T03-C1 follow-ups remain open (including actual Supabase repository integration verification, optional `expectedSubmittedAt` compatibility note, five source-inspection-only scenarios, two staging-pending scenarios, and resubmission-after-deadline policy decision).
