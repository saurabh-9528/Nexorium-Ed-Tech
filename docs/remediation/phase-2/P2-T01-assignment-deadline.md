# P2-T01 — BUG-025: Assignment Deadline Enforcement

| Field | Value |
| :--- | :--- |
| Bug ID | BUG-025 |
| Task ID | P2-T01 |
| Priority | P1 — High |
| Phase | Remediation Phase 2 — High Priority Bug Resolution |
| Status | **IMPLEMENTED AND LOCALLY VERIFIED** (Pending PM Review / Staging Verification) |
| Date | 2026-12-26 |
| Branch / Base commit | `feat/nexorium-platform-v1` @ `5623f4087a1ccd3fb2e5148e24cb954eb1c387a2` (all work uncommitted) |
| Tracker | [ISSUE_TRACKER.md](../ISSUE_TRACKER.md) |

---

## 1. Executive Summary

`submitAssignment` in `src/modules/assessments/services/assessments.service.ts` previously never inspected `assignment.dueAt`, allowing students to submit and resubmit assignments indefinitely after the deadline. The frontend (`MyLearningWorkspace.tsx`) also omitted deadline display and never disabled submission controls when an assignment closed.

P2-T01 resolves **BUG-025** with zero database migrations and zero new dependencies:

- **Shared deadline helper (`src/modules/assessments/lib/deadline.ts`):** Pure, client- and server-safe helper implementing timezone-aware UTC epoch comparisons (`nowMs <= dueAtMs` permitted; `nowMs > dueAtMs` rejected; `null`/empty open; invalid string fails closed) and readable formatting with timezone.
- **Authoritative server-side enforcement (`assessments.service.ts`):** Validates deadline **before** file upload processing and **re-fetches and re-validates** `dueAt` immediately after upload before `upsertSubmission` (covering resubmissions, deadline shortening during upload, and UTC timestamp persistence). Rejects expired submissions with `422 UNPROCESSABLE_ENTITY` (`"The submission deadline for this assignment has passed."`) and invalid deadline config with `500 INTERNAL_ERROR`.
- **Temporary file cleanup (`assessments.repository.ts` + service):** On post-upload deadline rejection or DB persistence failure, performs best-effort cleanup of **only** the newly uploaded temporary file (`deleteSubmissionFile`), never deleting previously valid submission files.
- **Offset-aware schema (`assessments.schema.ts`):** Updated `dueAt` to `z.string().datetime({ offset: true })` so valid IST/offset timestamps (e.g., `+05:30`) are accepted alongside `Z` (UTC).
- **Frontend (`AssignmentSubmissionCard.tsx` + `MyLearningWorkspace.tsx`):** Displays deadline badge with timezone (or `"No deadline"`), disables text/file/submit controls when expired or invalid, renders accessible `role="status"` messaging, and schedules a single unmount-cleaned `setTimeout` so deadlines passing while the page remains open disable controls immediately without polling.

---

## 2. Confirmed Root Cause & Business Rules

- **Root cause:** Missing `dueAt` check in `submitAssignment`, no pre-/post-upload check or temp-file cleanup, and missing deadline UI state in `MyLearningWorkspace.tsx`.
- **Business rules applied:**
  - `dueAt === null` / empty: open (subject to enrollment and graded-lock rules).
  - `serverNow <= dueAt`: permitted (submission exactly at deadline is allowed).
  - `serverNow > dueAt`: rejected with `422 UNPROCESSABLE_ENTITY` (no grace period or late-submission policy exists in current product rules).
  - Resubmissions follow the exact same deadline rules; existing `graded` submissions remain immutable (`422`).
  - Existing valid submissions, files, grades, and feedback remain untouched.

---

## 3. Files Created and Modified

### Created in P2-T01
- `src/modules/assessments/lib/deadline.ts`
- `src/modules/assessments/components/AssignmentSubmissionCard.tsx`
- `src/modules/assessments/__tests__/assignment-deadline.test.ts` (13 tests)
- `tests/e2e/assignment-deadline.spec.ts` (5 responsive Playwright tests)
- `docs/remediation/phase-2/evidence/P2-T01/assignments-{360,375,768,1024,1440}.png`
- `docs/remediation/phase-2/P2-T01-assignment-deadline.md`

### Modified in P2-T01
- `src/modules/assessments/schemas/assessments.schema.ts` (`offset: true` on `dueAt`)
- `src/modules/assessments/repositories/assessments.repository.ts` (`submittedAt?` parameter, optional `deleteSubmissionFile`)
- `src/modules/assessments/services/assessments.service.ts` (`now?` injection, pre-/post-upload deadline check, temp-file cleanup)
- `src/modules/enrollments/components/MyLearningWorkspace.tsx` (renders `AssignmentSubmissionCard`)
- `docs/remediation/ISSUE_TRACKER.md`

### Database Changes
- **None.** `assignments.due_at` is already `timestamptz NULL` (timezone-aware UTC storage in PostgreSQL).

---

## 4. Verification Results

| Check | Result | Exit Code |
| :--- | :--- | :---: |
| `npm run typecheck` | Clean | **0** |
| `npm run lint` | 0 errors, 0 warnings | **0** |
| `npm test` (DB env unset) | **34 passed \| 3 skipped (37 files); 197 passed \| 40 skipped (237 tests)** (+13 new BUG-025 tests) | **0** |
| Clean `npm run build` | **62/62 static pages generated** | **0** |
| `npm run test:e2e` | **20/20 passed**, natural exit (`E2E_EXIT=0`, 50.99s, `LISTENING_3000=0`) (+5 new `assignment-deadline.spec.ts` tests) | **0** |
| DB-backed payment regression suite | Verified via `run-p1-t02-f1-c1-db.ps1` (40/40 passed; see final report) | **0** |

- **Total unique passing automated tests:** **257** (`197` regular + `40` DB-backed + `20` Playwright E2E).
- **Browser evidence:** 5 synthetic responsive screenshots under `docs/remediation/phase-2/evidence/P2-T01/` (`360px`, `375px`, `768px`, `1024px`, `1440px`, 0 horizontal overflows). Clearly distinguished as synthetic mocked UI verification.

---

## 5. Remaining Limitations

- Best-effort `deleteSubmissionFile` logs `[ASSESSMENT_TEMP_UPLOAD_CLEANUP_FAILED]` if Supabase Storage delete fails; automated orphan-file sweeping is out of scope.
- `MyLearningWorkspace` displays `serverRejectedMessage` via the workspace-level alert on API rejection; live staging verification against real Supabase Storage remains pending.
- `BUG-026`, `BUG-027`, and all Phase 1 external verification gates remain out of scope / pending.
