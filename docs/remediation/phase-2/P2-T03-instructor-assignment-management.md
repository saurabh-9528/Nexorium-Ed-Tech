# P2-T03 — Instructor Assignment Management & Grading (BUG-027)

- **Phase:** 2 — High Priority Bug Resolution
- **Task ID:** P2-T03
- **Bug ID:** BUG-027
- **Priority:** P1 — High
- **Branch / HEAD:** `feat/nexorium-platform-v1` @ `5623f4087a1ccd3fb2e5148e24cb954eb1c387a2`
- **Status:** **LOCALLY RESOLVED — Staging verification pending**
- **Production Readiness:** NOT READY / Production deployment NOT AUTHORIZED

## 1. Objective & Scope

Complete the instructor-side assignment management workflow inside the existing Instructor Course Studio (`InstructorCoursesWorkspace.tsx`):

- Instructor-owned course assignment listing and creation (title, instructions, optional timezone-aware deadline, maximum marks, file-upload toggle, inline validation, double-submit prevention, cancel, refresh).
- Submission review and student-visible grading/feedback (legitimate `0` score, bounds `0..maxScore`, multiline/Hindi/Unicode feedback, resubmission request, error preservation on failure).
- Authorized private submitted-file access (`GET /api/v1/assessments/submissions/[submissionId]/file`) returning bounded 300s signed URLs with `Cache-Control: private, no-store`.
- Optimistic concurrency guard (`expectedSubmittedAt`) on `PATCH /api/v1/assessments/submissions/[submissionId]/grade` returning `409 CONFLICT` when a newer student resubmission exists.

Out of scope (preserved / not implemented): BUG-024 (full course module/lesson authoring), AI grading, unrelated analytics, payment changes, protected video changes, historical migration edits.

## 2. Files Modified & Created

### Modified
- `src/modules/assessments/schemas/assessments.schema.ts` — Added optional `expectedSubmittedAt: z.string().datetime({ offset: true }).optional()` to `gradeSubmissionSchema`.
- `src/modules/assessments/types/assessments.types.ts` — Added `SubmissionCountsDTO`.
- `src/modules/assessments/services/assessments.service.ts` — Added optimistic concurrency guard in `gradeSubmission` (`409 CONFLICT` on timestamp mismatch) and added `getInstructorSubmissionFileUrl(actor, submissionId, deps)`.
- `src/modules/courses/components/InstructorCoursesWorkspace.tsx` — Added empty-courses state and per-course `Manage Assignments` toggle rendering `InstructorAssignmentsPanel`.
- `docs/remediation/ISSUE_TRACKER.md` — Added `BUG-027 / P2-T03`.
- `docs/api-documentation.md` — Added `GET /api/v1/assessments/submissions/:submissionId/file` and optional `expectedSubmittedAt` on `PATCH /api/v1/assessments/submissions/:submissionId/grade`.

### Created
- `src/app/api/v1/assessments/submissions/[submissionId]/file/route.ts` — Authenticated (`instructor|mentor|platform_admin|super_admin`) bounded signed URL endpoint with `NO_STORE_HEADERS`.
- `src/modules/assessments/components/InstructorAssignmentsPanel.tsx` — Assignment list, creation form, submission review, file access, grading & resubmission request panel.
- `src/modules/assessments/__tests__/instructor-assignment-management.test.ts` — 5 unit tests covering schema, ownership, file access, grading/concurrency, and connected service lifecycle.
- `src/modules/assessments/__tests__/assessments.db.test.ts` — 4 real PostgreSQL 16 integration tests covering timezone-aware/null `due_at`, `uq_submissions_assignment_student` + DB score bounds trigger, legitimate `0` score + Hindi/Unicode feedback, and resubmission request + optimistic concurrency conditional update.
- `tests/e2e/instructor-assignments.spec.ts` — 5 Playwright responsive tests (`360px`, `375px`, `768px`, `1024px`, `1440px`) capturing screenshots in `docs/remediation/phase-2/evidence/P2-T03/`.
- `docs/remediation/phase-2/P2-T03-test-evidence.csv` — Individual TC-001..TC-050 evidence matrix.

## 3. Verification Results

| Check | Command / Environment | Result | Exit Code |
| :--- | :--- | :--- | :--- |
| TypeScript | `npm run typecheck` | Passed | `0` |
| ESLint | `npm run lint` | Passed | `0` |
| Unit / Service Suite | `npm test` (DB env unset) | `36 passed \| 4 skipped (40)` files; `210 passed \| 44 skipped (254)` tests | `0` |
| Clean Production Build | Remove `.next`, then `npm run build` | Passed; 62/62 static pages generated; `/api/v1/assessments/submissions/[submissionId]/file` compiled as dynamic route | `0` |
| Playwright E2E | `npm run test:e2e` | `30 passed (47.2s)`, natural exit, `LISTENING_3000=0` | `0` |
| Disposable PostgreSQL 16 DB Suite | `run-p2-t03-db.ps1` (all 10 migrations applied) | `4 passed (4)` files; `44 passed (44)` tests (40 payment + 4 assessment) in `67.43s`; cluster stopped & deleted | `0` |

**Total Unique Passing Tests:** `210 + 44 + 30 = 284` (baseline entering P2-T03 was `270`; `+14` new tests added: `+5` unit, `+4` DB, `+5` E2E).

## 4. Visual Evidence

Sanitized synthetic responsive screenshots saved under `docs/remediation/phase-2/evidence/P2-T03/`:
- `instructor-assignments-360.png` (visually inspected — clean mobile stacking, readable Hindi feedback, zero overflow)
- `instructor-assignments-375.png`
- `instructor-assignments-768.png`
- `instructor-assignments-1024.png`
- `instructor-assignments-1440.png` (visually inspected — crisp desktop grid, zero clipping, clear status & error messaging)

## 5. Limitations & Remaining Follow-Ups

- Real Supabase Storage signed URL issuance/expiry and bucket ACL verification remain pending staging verification.
- Real staging end-to-end browser verification with live Supabase Auth sessions (instructor → student → instructor) remains pending.
- All Phase 1 (`P1-T01-CI`, `EXT-RZP-1/2`, `EXT-DB-1/2`, `EXT-MUX-1/2`, `EXT-PROD-1`, `BUG-022`, `BUG-007-GAP-1..3`) and P2-T01/P2-T02 follow-ups remain open and unchanged.
