# P2-T03-C1 — Grading Consistency & Concurrent Write Hardening (BUG-027)

- **Phase:** 2 — High Priority Bug Resolution
- **Task ID:** P2-T03-C1 (Parent: P2-T03)
- **Bug ID:** BUG-027
- **Priority:** P1 — High
- **Branch / HEAD:** `feat/nexorium-platform-v1` @ `5623f4087a1ccd3fb2e5148e24cb954eb1c387a2`
- **Status:** **LOCALLY RESOLVED — Staging verification pending**
- **Production Readiness:** NOT READY / Production deployment NOT AUTHORIZED

## 1. Confirmed Audit Findings (Before Fix)

1. **CRITICAL — Unconditional `gradeSubmission` DB write (TOCTOU race):** `assessments.service.ts` previously compared `expectedSubmittedAt` only after reading the row, then called `SupabaseAssessmentsRepository.gradeSubmission` with an unconditional `.update(...).eq("id", submissionId)`. A concurrent resubmission or second grading request between read and write could silently overwrite newer work or a finalized grade.
2. **HIGH — Unconditional `upsertSubmission` DB write:** `SupabaseAssessmentsRepository.upsertSubmission` previously used `.upsert(..., { onConflict: "assignment_id,student_id" })` without a `status <> 'graded'` guard, allowing a racing student resubmission to overwrite a concurrently finalized grade.
3. **HIGH — Missing Stale-Submission Conflict UX:** `InstructorAssignmentsPanel.tsx` previously rendered only a generic inline error on `409 CONFLICT` without a dedicated conflict banner or `"Reload latest submission"` action.
4. **MEDIUM — Sub-millisecond Timestamp Precision:** `Date.parse(...)` truncated PostgreSQL `timestamptz` microsecond precision (6 digits → 3 digits).

`expectedSubmittedAt` remains **optional** in `gradeSubmissionSchema` to preserve backward compatibility with existing API callers (e.g. `assessments.service.test.ts`), while the service now always supplies `input.expectedSubmittedAt ?? submission.submittedAt` into the atomic conditional repository write.

## 2. Corrective Implementation

- **`src/modules/assessments/repositories/assessments.repository.ts`**
  - `gradeSubmission` now executes an atomic conditional update: `.eq("id", submissionId).neq("status", "graded")` plus `.eq("submitted_at", params.expectedSubmittedAt)` when provided, returning `null` when `0` rows match.
  - `upsertSubmission` now accepts optional `existingSubmissionId`: for existing submissions it executes `.update(...).eq("id", existingSubmissionId).neq("status", "graded")` (returning `null` if concurrently graded); for new submissions it executes `.insert(...)` and maps PostgreSQL `23505` to `null` rather than overwriting.
- **`src/modules/assessments/services/assessments.service.ts`**
  - Added `parseIsoToMicros` / `areSubmissionTimestampsEqual` for exact microsecond UTC comparison across equivalent timezone offsets (`+05:30` vs `Z`).
  - `gradeSubmission` rejects already-`graded` submissions with `409 CONFLICT`, always passes `expectedSubmittedAt` to the repository, maps `null` return to `409 CONFLICT`, and logs audit events only after DB success.
  - `submitAssignment` passes `existingSubmissionId`, cleans up any temporary uploaded file on `null` return, and throws `422 UNPROCESSABLE_ENTITY`.
- **`src/modules/assessments/components/InstructorAssignmentsPanel.tsx`**
  - Added per-submission `conflictById` / `reloadedNoticeById` state handling `409 CONFLICT` with message `"This submission has changed since you opened it. Please review the latest submission before grading."`, preserving unsaved feedback/score, and providing `"Reload latest submission"` (`data-testid="reload-submission-button"`).

Zero new database migrations were required.

## 3. TC-001 through TC-020 Verification Matrix

| ID | Scenario | Layer / Evidence | Status |
| :--- | :--- | :--- | :--- |
| TC-001 | Normal grading succeeds | Real PG (`assessments.db.test.ts`) + Unit | PASS |
| TC-002 | Legitimate zero-grade submission | Real PG (`assessments.db.test.ts`) + E2E | PASS |
| TC-003 | Instructor grades exact reviewed submission | Real PG (`assessments.db.test.ts`) | PASS |
| TC-004 | Student resubmits before grading is saved | Real PG (`assessments.db.test.ts`) + E2E | PASS |
| TC-005 | Submission changes between validation and persistence | Real PG atomic predicate (`assessments.db.test.ts`) | PASS |
| TC-006 | Two concurrent grading requests serialize; exactly one wins | Real PG `Promise.allSettled` (`assessments.db.test.ts`) | PASS |
| TC-007 | Repeated identical grading request rejected cleanly (`409`) | Real PG (`status <> 'graded'`) + Unit | PASS |
| TC-008 | Previously finalized grade is preserved | Real PG (`assessments.db.test.ts`) | PASS |
| TC-009 | Student resubmission racing after final grading rejected (`422`) | Real PG (`assessments.db.test.ts`) | PASS |
| TC-010 | Grading DB failure preserves data (audit skipped) | Source inspection + service order | VERIFIED_BY_SOURCE |
| TC-011 | Existing feedback unchanged on conflicting update | Real PG (`assessments.db.test.ts`) | PASS |
| TC-012 | Equivalent timestamp offsets (`+05:30` vs `Z`) | Real PG + `areSubmissionTimestampsEqual` | PASS |
| TC-013 | Microsecond database timestamp precision (1 µs mismatch) | Real PG (`assessments.db.test.ts`) | PASS |
| TC-014 | Missing `expectedSubmittedAt` safely uses read row's `submittedAt` | Unit (`assessments.service.test.ts`) + Source | PASS |
| TC-015 | Authorized resubmission-request workflow | Unit + Schema + Source | PASS |
| TC-016 | Expired assignment retains existing grades | Real PG (`assessments.db.test.ts`) | PASS |
| TC-017 | Student retrieves final consistent grade | Real PG (`assessments.db.test.ts`) | PASS |
| TC-018 | Instructor reloads changed submission | Playwright (`grading-consistency.spec.ts`) | PASS |
| TC-019 | Existing submitted file reference preserved | Real PG (`assessments.db.test.ts`) | PASS |
| TC-020 | Concurrent operations leave valid final DB state | Real PG (`assessments.db.test.ts`) | PASS |

## 4. Previous P2-T03 Evidence CSV Audit (`TC-001`..`TC-050`)

Audited [P2-T03-test-evidence.csv](P2-T03-test-evidence.csv):
- **Verified by execution (Unit / Real PG / Playwright):** `43` rows (`TC-001`..`TC-012`, `TC-015`, `TC-018`..`TC-027`, `TC-029`..`TC-048`)
- **Verified by source inspection only:** `5` rows (`TC-013`, `TC-014`, `TC-016`, `TC-017`, `TC-028`)
- **Pending staging / external verification:** `2` rows (`TC-049`, `TC-050`)
- **Failed / Fabricated:** `0`

## 5. Verification Results

| Check | Result | Exit Code |
| :--- | :--- | :--- |
| `npm run typecheck` | Passed | `0` |
| `npm run lint` | Passed | `0` |
| `npm test` (DB env unset) | `36 passed \| 4 skipped (40)` files; `210 passed \| 45 skipped (255)` tests | `0` |
| Clean `npm run build` (after removing `.next`) | Passed; `62/62` static pages generated | `0` |
| `npm run test:e2e` | `32 passed (1.6m)`, natural exit, `LISTENING_3000=0` | `0` |
| Disposable PostgreSQL 16 DB suite (10 migrations) | `4 passed (4)` files; `45 passed (45)` tests (`40` payment + `5` assessment) in `64.46s`; cluster stopped & deleted | `0` |

**Total unique passing tests:** **`287`** (`210` regular + `45` real PG DB + `32` Playwright E2E; baseline was `284`). Skipped DB tests in `npm test` are not double-counted.

## 6. Visual Evidence

Visually inspected sanitized screenshots under `docs/remediation/phase-2/evidence/P2-T03-C1/`:
- `conflict-360.png` — clean mobile conflict alert, `"Reload latest submission"` button, preserved `0` score & Hindi draft feedback, zero overflow.
- `conflict-1440.png` — clean desktop conflict alert, preserved draft state, zero clipping.

## 7. Remaining Limitations & Recommendations

- **BUG-027:** Ready for **local closure** (staging Supabase Storage ACL/signed URL verification and live multi-role session verification remain pending).
- **Resubmission requested after deadline:** Documented as a **pending product policy decision**; no automatic deadline extension was introduced.
- **P2-T04:** Ready to begin upon Project Manager approval.
- All Phase 1 (`P1-T01-CI`, `EXT-RZP-1/2`, `EXT-DB-1/2`, `EXT-MUX-1/2`, `EXT-PROD-1`, `BUG-022`, `BUG-007-GAP-1..3`), P2-T01, and P2-T02 pending follow-ups remain open.
