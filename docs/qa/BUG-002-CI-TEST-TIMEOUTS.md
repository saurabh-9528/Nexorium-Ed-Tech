# BUG-002 - CI Test Timeouts Caused by Unintended Supabase Network Calls

**Date:** 2026-12-27 | **Branch / HEAD:** `feat/nexorium-platform-v1` @ `5762f86aa436abfc0f74dcd3eb55e84896ca49d2`
**Priority:** HIGH | **Status:** FIXED AND VERIFIED

## 1. Executive Summary

BUG-002 was a **unit-test isolation defect**, not a production business-logic defect. Business-service tests supplied fake repositories and audit loggers but omitted the existing optional `notificationDeps` dependency-injection seam. Successful service paths therefore invoked notification producers with their production defaults, which created a Supabase admin client against the CI placeholder URL and attempted profile, course, project-member, recipient-RPC, and outbox-RPC requests over the network.

The deterministic fix injects a shared in-memory notification dependency fixture through the existing `notificationDeps` parameter in affected unit tests. Production code, CI variables, timeouts, assertions, and skipped PostgreSQL suites were left unchanged. Additional focused regressions cover environment independence, zero outbound `fetch` calls, notification behavior, failure handling, and preserved business logic.

**Measured result:** the full unit suite now passes **324/324 executed tests** with **0 failures**, **74 unchanged DB-backed skips**, and **0 outbound fetch attempts** under all four environment configurations (A-D). Three consecutive CI-equivalent runs and parallel/sequential full runs all passed.

## 2. Defect Overview

- **Bug ID:** BUG-002
- **Title:** CI Test Timeouts Caused by Unintended Supabase Network Calls
- **Symptom:** Vitest unit tests timed out at the default 5s test timeout in CI when the quality job exported placeholder Supabase credentials. Failures were intermittent under real DNS rejection and deterministic when outbound `fetch` was made to hang.
- **CI environment:** `NEXT_PUBLIC_APP_URL=http://localhost:3000`, `NEXT_PUBLIC_SUPABASE_URL=https://placeholder.supabase.co`, `NEXT_PUBLIC_SUPABASE_ANON_KEY=placeholder-anon-key`, `SUPABASE_SERVICE_ROLE_KEY=placeholder-service-role-key`.
- **Observed impact:** no production runtime impact. CI quality-gate reliability was affected because isolated business-logic tests depended on ambient network behavior.
- **Affected surface:** unit tests for assessments, certificates, colleges, courses, enrollments, notifications, payments, projects, students, and the RBAC/security suite.

## 3. Severity and Priority

- **Severity:** High for CI reliability; Low for production runtime (no production code defect).
- **Priority:** HIGH (assigned).
- **User impact:** none in production behavior; CI results were unreliable and blocked deterministic verification.

## 4. Scope and Constraints

**In scope:**
- Independently diagnose the timeout and warning logs.
- Isolate affected unit tests through existing DI, without changing production behavior.
- Preserve meaningful notification coverage and existing business assertions.
- Add regression coverage for environment independence, network isolation, notification behavior, and preserved logic.
- Verify the full suite under environments A-D, targeted/module suites, BUG-001 SEO coverage, parallel and sequential runs, three consecutive CI-equivalent runs, and the CI static/build sequence.

**Constraints honored:**
- No production source code changes.
- No changes to `.env.local`, `.env.example`, CI YAML, or CI variables.
- No global or per-test timeout increases.
- No tests skipped, disabled, deleted, or weakened.
- No entire business service mocked away.
- No production notification, authorization, audit, payment, or enrollment logic disabled.
- All 74 PostgreSQL-backed tests remain skipped by their existing database environment gate and were not executed or reported as passed.
- No commit, push, deploy, PR, or BUG-003/004 work.

## 5. Root Cause Analysis

### Confirmed causal chain

1. The notification producer layer supports optional dependency injection through `BusinessEventProducerDeps` in `src/modules/notifications/events/notification-producers.ts`.
2. `resolveProducerDeps(deps)` falls back to production defaults whenever a dependency is not supplied: `listRecipientsByRole`, `listCourseEnrolledStudentIds`, `getProfileName`, `getCourseTitle`, `getOpportunityTitle`, `listProjectMemberIds`, and `enqueue`.
3. Those defaults call `getSupabaseAdminClient()` and execute Supabase queries or RPCs (`profiles`, `courses`, `project_members`, `opportunities`, `list_notification_recipients_by_role`, `list_course_enrolled_student_ids`, and `enqueue_notification_deliveries`).
4. `getServerEnv()` validates the placeholder CI values only for presence/URL shape, so the admin client is created successfully for `https://placeholder.supabase.co`. `isSupabaseConfigured()` rejects placeholder URLs, but the admin client and producer defaults do not consult it.
5. Affected service unit tests injected fake repositories/audit dependencies but omitted `notificationDeps`. Successful paths that reached a notification producer therefore attempted real network I/O inside an otherwise unit-level test.
6. `emitEventSafely()` catches enqueue errors by design and logs `[NOTIFICATION_EVENT_ENQUEUE_FAILED]`, so service behavior completed or hung only according to network timing, masking the test-isolation defect.

### Retry amplification

`@supabase/postgrest-js@2.120.0` (installed through `@supabase/supabase-js`) enables retries by default (`DEFAULT_MAX_RETRIES = 3`, `retryEnabled = true`) with exponential delays of 1s, 2s, and 4s. Network rejection triggers retries, so even a fast `ENOTFOUND`/rejected fetch can consume the entire 5s Vitest timeout budget. A hang never resolves and also times out. Therefore, making fetches fail faster would not be a correct fix; removing unintended network calls from unit tests is required.

### Classification

**Test defect: missing deterministic dependency injection and test isolation.** Production implementations and the intentional notification validation/error contract are correct.

## 6. Failure Classification: `INVALID_NOTIFICATION_EVENT` and `NOTIFICATION_EVENT_ENQUEUE_FAILED`

| Signal | Where it originated | Classification | Resolution / retained coverage |
| --- | --- | --- | --- |
| `INVALID_NOTIFICATION_EVENT` | `enqueueNotificationDeliveries()` validates events with Zod, including UUID recipient IDs, and throws this deterministic error for invalid events. | **Expected negative behavior.** Tests in `notification-worker.test.ts` intentionally assert this rejection for invalid audiences and malformed metadata. | Preserved unchanged; new regression also confirms invalid recipient IDs reject before repository enqueue. |
| `NOTIFICATION_EVENT_ENQUEUE_FAILED` warning with `INVALID_NOTIFICATION_EVENT` | Passing service tests supplied non-UUID fixture IDs such as `student-1` or `course-1`, while production default enqueue still ran. Validation rejected the fixture, `emitEventSafely()` caught it, and the test still passed while emitting a warning. | **Invalid test fixture / isolation gap**, not an application defect. | Affected business tests now supply fake `enqueue` and lookup dependencies. Full-suite run logs contain no residual `INVALID_NOTIFICATION_EVENT` or `NOTIFICATION_EVENT_ENQUEUE_FAILED` warnings. |
| `NOTIFICATION_EVENT_ENQUEUE_FAILED` warning with transport/outbox error | `emitEventSafely()` intentionally catches enqueue failures, logs structured context, returns `{ inserted: 0, deduplicated: 0 }`, and allows core business operations such as payment settlement to complete. | **Intended fail-safe notification behavior**, not an application defect. | Preserved and explicitly covered by existing `business-events.service.test.ts` and new `notification-isolation.test.ts` error-handling test. |

## 7. Reproduction Steps

1. Start from a clean BUG-002 baseline at HEAD with all dependencies installed.
2. Export the CI environment values listed in Section 2 (or only the three Supabase placeholder values for configuration C).
3. Run the full suite:
   ```powershell
   npx vitest run
   ```
4. Observe Vitest 5s timeout failures in tests that reach notification producers without `notificationDeps`.
5. For deterministic diagnosis without contacting the external internet, run the suite with a Node preload that intercepts non-loopback `fetch` and either records-and-hangs it or records-and-rejects it.
   - Hanging interceptor baseline: **23 outbound requests** and **17 failed tests across 10 files**.
   - Rejecting interceptor on the certificate issue test: 3 attempts each for the profile and course lookups within 5s, matching the 1s/2s/4s PostgREST retry schedule.

## 8. Baseline Evidence

### Pre-fix test results

| Baseline | Environment / transport | Passed | Failed | Skipped | Total | Notes |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| A/B | No Supabase placeholders / only app URL | 315 | 0 | 74 | 389 | No outbound Supabase path was reached under A/B; these configurations hid the defect. |
| CI / D (real placeholder DNS) | Full CI env, normal network stack | 304 | 11 | 74 | 389 | Intermittent 5s timeouts depending on rejection/retry timing. |
| C | Only Supabase placeholders | Not separately recorded pre-fix | - | - | - | Uses the same placeholder path as D; the same mechanism applies. |
| Diagnostic D (hanging fetch) | Full CI env, deterministic hang | 298 | 17 | 74 | 389 | 10 affected files; 23 outbound fetch attempts. |
| Diagnostic targeted (hanging fetch) | Affected subset | 26 | 14 | 0 | 40 | 20 outbound fetch attempts. |
| Real placeholder targeted (reject fetch) | Certificate issue case | 7 | 1 | 0 | 8 | Profile/course lookups attempted 3 times before the 5s timeout. |

### Baseline outbound request destinations (diagnostic D hang, 23 total)

All requests targeted `https://placeholder.supabase.co`:

- `GET /rest/v1/profiles` - 8 attempts
- `GET /rest/v1/courses` - 7 attempts
- `POST /rest/v1/rpc/list_notification_recipients_by_role` - 3 attempts
- `POST /rest/v1/rpc/list_course_enrolled_student_ids` - 3 attempts
- `POST /rest/v1/rpc/enqueue_notification_deliveries` - 1 attempt
- `GET /rest/v1/project_members` - 1 attempt

### Baseline 17 failing tests (10 files)

- `src/tests/security/rbac-and-isolation.test.ts` - 2 tests (student verification flow; payment webhook flow)
- `src/modules/assessments/__tests__/assessments.service.test.ts` - 1 test (grade success)
- `src/modules/assessments/__tests__/instructor-assignment-management.test.ts` - 3 tests (assignment creation, grading guards/success, connected journey)
- `src/modules/enrollments/__tests__/enrollments.service.test.ts` - 1 test (unverified student allowed when gate is off)
- `src/modules/courses/__tests__/course-authoring.test.ts` - 1 test (publish draft course)
- `src/modules/certificates/__tests__/certificate-entropy-b2.test.ts` - 1 test (certificate issue with valid UUIDs reaches outbox RPC)
- `src/modules/payments/__tests__/payments.service.test.ts` - 5 tests (TC-001/002, TC-003, TC-028/029, TC-013, TC-016)
- `src/modules/students/__tests__/students.service.test.ts` - 1 test (non-partner college anti-spoofing submission)
- `src/modules/projects/__tests__/project-join-b2.test.ts` - 1 test (verified student joins open project)
- `src/modules/projects/__tests__/projects.service.test.ts` - 1 test (assigned mentor milestone review)

The discrepancy between 23 fetch attempts and 17 failures is explained by producer behavior: some failures occurred during pre-enqueue lookups (profile/course/project-member/recipient lookup calls), while the valid-UUID certificate path reached the real outbox RPC; other passing service tests with non-UUID fixture IDs failed schema validation synchronously inside the caught producer path before network I/O and emitted warnings.

## 9. Affected Files

### New files

- `src/tests/helpers/notification-test-deps.ts` - shared deterministic notification dependency fixture.
- `src/modules/notifications/__tests__/notification-isolation.test.ts` - 5 focused isolation, validation, payload, deduplication, and error-handling regressions.
- `src/tests/regression/bug002-environment-independence.test.ts` - 4 environment-matrix regression tests covering A-D.
- `docs/qa/BUG-002-CI-TEST-TIMEOUTS.md` - this QA report.

### Modified test files (isolation via existing `notificationDeps` DI only)

- `src/tests/security/rbac-and-isolation.test.ts`
- `src/modules/assessments/__tests__/assessments.service.test.ts`
- `src/modules/assessments/__tests__/assignment-deadline.test.ts`
- `src/modules/assessments/__tests__/instructor-assignment-management.test.ts`
- `src/modules/certificates/__tests__/certificate-entropy-b2.test.ts`
- `src/modules/certificates/__tests__/certificates.service.test.ts`
- `src/modules/colleges/__tests__/colleges.service.test.ts`
- `src/modules/courses/__tests__/course-authoring.test.ts`
- `src/modules/enrollments/__tests__/enrollments.service.test.ts`
- `src/modules/payments/__tests__/payments.service.test.ts`
- `src/modules/projects/__tests__/project-join-b2.test.ts`
- `src/modules/projects/__tests__/projects.service.test.ts`
- `src/modules/students/__tests__/students.service.test.ts`

No production files were changed for BUG-002. BUG-001 files and pre-existing unrelated working-tree changes were preserved untouched.

## 10. Implementation Details

### Shared fixture (`createNotificationTestDeps`)

The helper returns:

- `deps`: a complete `notificationDeps` object containing Vitest mocks for `enqueue`, `listRecipientsByRole`, `listCourseEnrolledStudentIds`, `getProfileName`, `getCourseTitle`, `getOpportunityTitle`, and `listProjectMemberIds`.
- `captured`: ordered array of `NotificationEvent` objects passed to the fake enqueue.
- Individual mock spies for assertions on lookup arguments and counts.

Default behavior is fully deterministic and synchronous/microtask-only:

- Lookups return caller-supplied values or deterministic fallbacks (`Test Learner`, `Test Course`, `Test Opportunity`, and empty lists).
- `enqueue` records events in memory and computes `inserted = sum(unique normalized recipients * unique channels)` with `deduplicated = 0`.
- Callers can supply `roleRecipientIds`, `courseStudentIds`, `projectMemberIds`, profile/course/opportunity names, custom `enqueue`, fixed `enqueueResult`, or `enqueueError`.
- No Supabase client, fetch, email provider, payment gateway, or timer is created by the fixture.

Each affected test now passes `notificationDeps: createNotificationTestDeps(...).deps` through the service's existing dependency object. Business repository doubles, rate limiters, gateways, and assertions remain unchanged.

## 11. Test Isolation Design

- **Primary mechanism:** repository-level/business-service doubles plus existing `notificationDeps` DI. This follows the preferred fix order and avoids production changes.
- **No global production mocking:** notification validation, content rendering, templates, schema rules, and producer logic remain real and are exercised directly by dedicated notification tests.
- **No timers or unresolved promises:** fixture functions resolve immediately; no pending network handles remain after tests finish.
- **Scoped fetch guards in regression tests:** new tests install `vi.stubGlobal("fetch", spy)` that throws if called, assert `fetch` was never invoked, and restore globals/env/spies in `afterEach`.
- **Diagnostic preload evidence:** full-suite runs under A-D used a Node preload recording any non-loopback fetch; all recorded `0` outbound attempts. Vitest's existing `notification-worker.test.ts` fetch stub remains compatible and is restored with `vi.unstubAllGlobals()`.
- **No interference with DB suites:** all 74 DB-backed tests remain skipped behind their existing `NEXORIUM_TEST_DATABASE_URL` gates. None of the new helper code is imported by DB suites or production code.

## 12. Notification Behavior Preservation

The new `notification-isolation.test.ts` and existing notification/payment/service suites verify:

- **Event types:** `certificate.issued`, `verification.submitted`, `payment.captured.settled`, `enrollment.activated`, `assignment.submitted`, plus the broader event catalog in `business-events.service.test.ts`.
- **Recipients:** UUID student/admin/reviewer recipients, role-based fan-out arguments (`["super_admin", "platform_admin", "college_admin"]`, college ID, limit, offset), and role recipient IDs.
- **Source and occurrence IDs:** certificate/source occurrence ID, verification `${profileId}.s0`, payment transaction occurrence with order source, enrollment `${enrollmentId}.paid`, assignment `sub-1.1`.
- **Channels:** `["in_app", "email"]` and `["in_app"]`, preserved in order and deduplicated.
- **Payloads and content:** exact title, message, action URL, variables (`name`, `courseTitle`, `certificateNumber`, `amountInr`), and exact outbox entry payloads for in-app and email channels.
- **Enqueue count:** exact call counts for certificate issue, payment settlement, and multi-flow regression; outbox entries expand per recipient/channel.
- **Duplicate prevention:** `emitEventSafely()` normalizes and deduplicates recipients (case-insensitive/trimmed) and channels before enqueue; duplicate `enqueueResult.deduplicated` counts are propagated; outbox idempotency keys remain deterministic (`eventType:occurrenceId:recipientUserId:channel`); database uniqueness remains covered by the untouched skipped DB suite.
- **Validation boundary:** deliverable enqueue generation still rejects a non-UUID recipient with `INVALID_NOTIFICATION_EVENT` before calling the repository, and valid events produce both expected in-app and email entries.
- **Error handling:** rejected enqueue logs `[NOTIFICATION_EVENT_ENQUEUE_FAILED]` with event/source/occurrence/recipient count/error context and returns zero counts; payment/service flows remain non-blocking as designed.

## 13. Regression Test Coverage

### `src/modules/notifications/__tests__/notification-isolation.test.ts` (5 tests)

1. Isolates producer lookups and enqueue behind deterministic in-memory dependencies while `fetch` is blocked; asserts exact certificate event and verification role fan-out.
2. Preserves payment notification recipients, IDs, channels, payload, exact enqueue count, and title/message/amount formatting.
3. Deduplicates recipients/channels before dispatch and preserves `deduplicated` result counts.
4. Logs `NOTIFICATION_EVENT_ENQUEUE_FAILED` and returns zero counts when enqueue rejects.
5. Keeps schema validation (`INVALID_NOTIFICATION_EVENT`) and deterministic outbox entry/idempotency-key generation at the real enqueue boundary.

### `src/tests/regression/bug002-environment-independence.test.ts` (4 parameterized tests)

Runs three isolated business flows end-to-end with fake repos and notification DI under each of A, B, C, and D while blocking `fetch`:

- Student non-partner academic submission -> `verification.submitted`.
- Certificate issuance -> `certificate.issued`.
- Razorpay signed webhook -> `payment.captured.settled` + `enrollment.activated`.

Asserts business results, exact event order/types, occurrence/source IDs, recipients, channels, payload variables, 4 enqueue calls, and zero fetch calls.

Existing `business-events.service.test.ts`, `notification-worker.test.ts`, `notification-outbox.service.test.ts`, and `notifications.service.test.ts` remain intact and green.

## 14. Environment Testing Matrix

All post-fix full-suite rows ran the complete unit suite (70 test files, 398 tests) with a hanging outbound-fetch diagnostic preload.

| Environment | Variables supplied | Files | Passed | Failed | Skipped | Total | Outbound fetches | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | --- |
| A | None (no Supabase env) | 70 | 324 | 0 | 74 | 398 | 0 | PASS |
| B | Only `NEXT_PUBLIC_APP_URL=http://localhost:3000` | 70 | 324 | 0 | 74 | 398 | 0 | PASS |
| C | Only placeholder Supabase URL/anon key/service role key | 70 | 324 | 0 | 74 | 398 | 0 | PASS |
| D | Full CI env (app URL + placeholder Supabase values) | 70 | 324 | 0 | 74 | 398 | 0 | PASS |

Observed wall times for A-D diagnostics: 11.28s, 10.43s, 9.54s, and 9.62s respectively. The hanging interceptor was never invoked.

## 15. Targeted and Module Suite Results

| Suite / scope | Files | Passed | Failed | Skipped | Result |
| --- | ---: | ---: | ---: | ---: | --- |
| Targeted affected tests (13 modified files + 2 new regression files) | 15 | 81 | 0 | 0 | PASS |
| Notifications unit + existing DB-gated files | 8 | 31 | 0 | 26 | PASS (unit only) |
| Combined notifications/payments/assessments/RBAC/SEO scope | 25 | 171 | 0 | 71 | PASS (unit only) |
| BUG-001 SEO suite (`metadata`, `certificate-share`, `json-ld`) | 3 | 27 | 0 | 0 | PASS |

The skipped tests in module-scoped runs are PostgreSQL-backed tests gated by `NEXORIUM_TEST_DATABASE_URL`; they were not executed and are not claimed as passing. BUG-001 SEO assertions (27 including `json-ld`) all pass, confirming no regression to approved BUG-001 changes.

## 16. Parallel, Sequential, and Repeatability Results

| Run | Mode | Files | Passed | Failed | Skipped | Wall time | Result |
| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |
| Full suite D | Parallel (default file parallelism) | 70 | 324 | 0 | 74 | ~9.8s | PASS |
| Full suite D | Sequential (`--no-file-parallelism`) | 70 | 324 | 0 | 74 | 47.46s | PASS |
| Consecutive CI-equivalent run 1 | Full env, `npx vitest run` | 70 | 324 | 0 | 74 | 12.41s | PASS |
| Consecutive CI-equivalent run 2 | Full env, `npx vitest run` | 70 | 324 | 0 | 74 | 13.27s | PASS |
| Consecutive CI-equivalent run 3 | Full env, `npx vitest run` | 70 | 324 | 0 | 74 | 12.29s | PASS |

All runs had exit code 0. The 74 skipped tests were identical across runs and correspond to the existing 10 PostgreSQL-backed DB files gated by `NEXORIUM_TEST_DATABASE_URL`:
`payments.settlement.db.test.ts` (27), `notification-worker.db.test.ts` (20), `payments.order-coordination.db.test.ts` (9), `assessments.db.test.ts` (5), `business-events.db.test.ts` (5), `payments.order-coordination.e2e-db.test.ts` (4), `college-approval.db.test.ts` (1), `courses.db.test.ts` (1), `lesson-progress.db.test.ts` (1), and `notification-outbox.db.test.ts` (1).

## 17. Static Quality, Build, and Diff Verification

Executed in required CI order under the full CI environment:

| Check | Command | Exit code | Result |
| --- | --- | ---: | --- |
| Initial typecheck | `npm run typecheck` | 0 | PASS |
| Lint | `npm run lint` | 0 | PASS (`eslint .`) |
| Production build | `npm run build` | 0 | PASS (Next.js 16.5.3, 62/62 static pages generated; existing middleware deprecation warning only) |
| Post-build typecheck | `npm run typecheck` | 0 | PASS |
| Whitespace / patch sanity | `git diff --check` | 0 | PASS (no whitespace errors) |
| Working tree | `git status --short` | - | Only expected BUG-002 changes plus pre-existing/BUG-001 files; no generated build artifacts tracked |

## 18. Application Behavior Impact

- **Production runtime behavior:** unchanged. All notification producers, templates, schema validation, retry/fail-safe handling, payment settlement, authorization, audit logging, and enrollment gates remain production code as before.
- **Notification semantics:** unchanged and explicitly verified for event content, recipients, channels, IDs, payloads, enqueue counts, deduplication, and failure fallback.
- **CI behavior:** deterministic unit tests no longer instantiate Supabase clients or depend on DNS/network timing; placeholder credentials no longer affect unit outcomes.
- **Observability:** successful business tests no longer emit misleading `INVALID_NOTIFICATION_EVENT`/`NOTIFICATION_EVENT_ENQUEUE_FAILED` warnings caused by non-UUID fixture IDs. Intentional negative validation and enqueue-failure coverage remains.

## 19. Remaining Risks and Limitations

- **PostgreSQL DB suites remain unexecuted locally:** 74 tests need the dedicated loopback PostgreSQL 16 environment described in CI (`NEXORIUM_TEST_DATABASE_URL`, migrations applied). This change does not modify, skip, or remove them; they should continue to be verified in the CI PostgreSQL job.
- **Pre-fix environment C was not separately recorded:** its behavior shares D's placeholder Supabase path and root cause; post-fix C is verified with 324 passes and zero fetch attempts.
- **Existing lint/build warnings:** Next.js reports the pre-existing middleware-to-proxy deprecation warning; unrelated to BUG-002 and intentionally not changed.
- **External providers:** real Supabase/Resend/Razorpay staging verification remains outside BUG-002 unit-test scope.
- **No runtime global network guard was added:** isolation is implemented via DI plus scoped test fetch guards, avoiding impact on DB/worker tests that legitimately use local transports.

## 20. Final Verification Status

**Verdict: FIXED AND VERIFIED**

- All 17 deterministic-hang failures are resolved; the suite passes in every environment A-D with zero outbound fetches.
- Full suite: **324 passed, 0 failed, 74 skipped (DB-gated), 398 total across 70 files**.
- Targeted affected tests: **81 passed**.
- Notification/payments/assessments/RBAC/SEO module suites: **171 passed, 0 failed** (71 DB-gated skips).
- BUG-001 SEO suite: **27 passed**.
- Parallel and sequential full suites: **PASS**.
- Three consecutive CI-equivalent full runs: **PASS**.
- `typecheck -> lint -> build -> typecheck`: **all PASS**.
- `git diff --check`: **PASS**; no commit/push/deploy/PR performed; BUG-002 work stops here pending explicit approval.
