# P2-T07-F1-C1 · Notification worker infrastructure

**A. NOTIFICATION INFRASTRUCTURE LOCALLY COMPLETE** · 2026-12-26 · PM review pending

BUG-032 remains open. The worker can persist and process explicitly enqueued synthetic occurrences. No business modules were connected, no notification UI changed and no live delivery, provider configuration, deployment, scheduled job, commit or push occurred.

## Baseline and audit

Root `C:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech`, branch `feat/nexorium-platform-v1`, HEAD `5623f4087a1ccd3fb2e5148e24cb954eb1c387a2`. The appendix records the original dirty tree and 12 migrations. Existing dependencies include Next 15 App Router on Vercel, React 19, Supabase JS 2 and SSR, Zod 3, TypeScript 5, Vitest 3, Playwright and Node fetch. The CLI uses the already installed vite-node from Vitest. No dependency installation or lockfile change for C1.

Inspected the original outbox DDL, Phase 7 notification RLS, profile activation, admin client, env validation, middleware and internal API conventions. Reviewed notifications.service, notifications.repository, notification types, outbox interface, Resend adapter and seven templates, F1 system report, event matrix, evidence CSV, delivery runbook and tracker. Existing outbox coverage included five processor tests and one direct PostgreSQL concurrency test. The notification center, direct broadcasts, list and mark-read paths remain separate. No production caller of the F1 outbox processor or concrete repository was present. The original service split insert from completion, ignored affected-row results, conflated provider and database exceptions, and relied on the source ID as the event. A repeated decision on the same resource could collide.

## Changes

New application files under src/modules/notifications include repositories/notification-outbox.repository.ts, services/notification-content.ts, services/notification-enqueue.service.ts and services/notification-worker.ts. Added src/app/api/internal/notifications/process/route.ts, migration 20261226000006_bug032_notification_worker.sql, __tests__/notification-worker.test.ts and notification-worker.db.test.ts, tests/db/notification-postgres.ts, tests/db/process-notifications.ts and tests/db/bug032-upgrade.sql.

Updated notification-outbox.service.ts, src/shared/lib/email/{types,resend.adapter}.ts, src/shared/lib/env.ts, .env.example, package.json, docs/{api-documentation,architecture,database-schema,deployment}.md, the tracker, F1 event matrix and delivery runbook. Created this report and the [case evidence](P2-T07-F1-C1-test-evidence.csv).

## Server integration contract for later review

Import enqueueNotificationEvent or enqueueNotificationDeliveries from the server-only notification-enqueue service. The caller must authorize the event and derive the audience from trusted domain records. The database checks active profiles and rejects the batch for an invalid recipient. There is no public enqueue API. Example for a future caller, not wired here:

```ts
await enqueueNotificationEvent({
  eventType: "assignment.graded",
  occurrenceId: persistedGradeDecisionId,
  sourceId: submissionId,
  recipientIds: [authorizedStudentId],
  channels: ["in_app", "email"],
  title: "Assignment graded",
  message: "Your result is available.",
  actionUrl: "/dashboard/courses",
  variables: { name, assignmentTitle, score, maxScore }
})
```

Use an immutable globally unique occurrence within its event type, or concatenate resource ID and immutable persisted version using a dot. The occurrence is a 1–128 character alphanumeric reference allowing dot, underscore and hyphen. Never use a fresh request UUID or clock on replay. Keep the original source reference separately. The four-part key eventType:occurrenceId:recipientUserId:channel preserves compatibility where a historical source itself identified the occurrence. Replays of old records must keep their original key. A reused occurrence with changed data retains the first payload. Distinct resource versions are the producer's responsibility. Business transaction coupling and durable capture of transition IDs remain C2 design work.

A batch accepts up to 100 expanded deliveries with optional scheduledAt (offset ISO timestamp), unique recipients and channels per event, allowlisted internal paths and event-derived template/category. Only compact variables persist for email, with at most five fields and an 8 KiB SQL payload ceiling. Unsupported email combinations reject the batch. Existing plain-text jobs use legacy fields. The repository returns inserted and deduplicated counts after normalization. findByIdentity exposes just ID, status and attempts. Admin RPC failures return sanitized operational errors.

## Delivery and recovery

- PostgreSQL returns only claimed rows via claim_notification_outbox_batch(p_batch_size, p_lease_seconds). Limits are 1–100 and 5–600 seconds. The concrete adapter validates ownership, UUIDs, timestamps, channel, attempts, state and metadata. Unsafe ownership responses fail closed. Malformed owned rows are failed individually.
- Due pending and retry_scheduled work enters processing under SKIP LOCKED with a new UUID and incremented attempt. Completion locks the row and checks ID, token, state and unexpired lease. False completion never increments success. A pre-send interruption is recoverable until the attempt ceiling.
- In-app insertion uses stored recipient and content, database creation time and unread default in the same transaction as accepted. A lost response cannot repeat the insert or reset a read row.
- begin_notification_email durably reserves DISPATCH_STARTED and resolves the current address. Provider I/O runs outside the transaction. Templates are rendered with escaped variables. The same row UUID is the [Resend idempotency key](https://resend.com/docs/dashboard/emails/idempotency-keys) on retry. Provider support is time-limited to 24 hours. Acceptance is not proof of inbox delivery.
- Missing address and noop-local become skipped. Explicit transient refusal uses retry_scheduled at 60, 300, 900 and 3600 seconds with longer provider Retry-After respected. PostgreSQL enforces the minimum using database time. Fifth failure is terminal. Explicit permanent rejection becomes failed. Ambiguous responses, transport exceptions and timeouts become failed/OUTCOME_UNKNOWN. Expired reserved work is quarantined on the next claim, including provider acceptance followed by a failed persistence call. A crash before an actual external send can therefore require manual review too. No exactly-once external guarantee.
- The service-only functions use a fixed empty search path. Tests denied anon and authenticated operational table reads/deletes and all five functions, exercised service_role calls and proved authenticated recipient isolation. The disposable bootstrap supplies auth.uid and test roles. Authenticated notification access grants were simulated only in the fixture. Existing RLS was preserved.
- Existing unique key, due time, recipient history and unread indexes remain. A partial locked_until index supports processing leases. No HTML archive, unbounded polling or history cleanup was added. Monitor query plans and capacity with staging data. Retain deduplication keys through any future archive policy.

See the [runbook](P2-T07-F1-delivery-runbook.md) for commands, schedule, HTTP responses, environment settings, deployment gates and rollback. The worker runs one five-row batch under a 25-second budget, 30-second function ceiling and 60-second lease. Only an authenticated server operator or scheduler can run it.

## Fresh verification

Windows, isolated PostgreSQL 16.16 on loopback port 55674. Times include command startup and exclude database provisioning. All final exits were 0. No local tests remain blocked.

| Command | Seconds | Passed | Failed | Skipped |
|---|---:|---:|---:|---:|
| npm run typecheck | 26.80 | clean | 0 | 0 |
| npm run lint | 11.96 | clean | 0 | 0 |
| npm test | 12.18 | 238 | 0 | 68 DB cases run separately |
| vitest run db.test.ts --exclude "**/notification-worker.db.test.ts" --no-file-parallelism --testTimeout=30000 | 47.93 | 48 | 0 | 0 |
| vitest run notification-worker.db.test.ts --testTimeout=30000 --reporter=verbose | 31.33 | 20 | 0 | 0 |
| npm run build | 47.35 | 62/62 static pages | 0 | 0 |
| npm run test:e2e -- --workers=2 | 48.00 | 51 | 0 | 0 |
| npm run notifications:process | 2.50 | 2 claimed, 1 in-app accepted and 1 skipped | 0 | — |
| psql -X -q -f tests/db/bug032-upgrade.sql | 0.26 | upgrade assertions | 0 | — |

**357 unique automated cases** = 238 regular (226 prior + 12 C1), 68 PostgreSQL (48 prior + 20 C1) and 51 Chromium. No double-counting of retries, smoke commands or mapped IDs. Playwright exited naturally and its PID file was absent. Earlier environment overrides caused four canonical URL failures in regular tests and a 30s sitemap timeout in the first browser run. Reinstating the canonical test origin and the project's offline placeholder URL convention fixed both without changing assertions. Initial console lint warnings were removed.

Regression runs included payment checkout, settlement, reconciliation and coordination (27 settlement + 9 coordination + 4 coordination integration DB cases), assessments (5 DB), course authoring (1 DB), durable progress (1 DB), F1 outbox (1 DB), protected video, adaptive HLS, assignments, deadline enforcement, student grades, instructor consistency, college onboarding and notification center.

The upgrade script ran after 12 migrations and verified legacy pending work, completed history and read status across migration 13. Separate fresh databases received all 13 migrations. The disposable cluster was stopped and its verified temporary directory removed.

### Concurrency observations

Each scenario used independent clients, asynchronous psql sessions, the concrete repository, real processor and mocked provider. Multiple recipients and channels appear in the 10 and 50 job runs. One temporary and one permanent refusal were injected in each larger run. The final three counts are persisted delivery states. No pending or processing rows remained in each scenario.

| Workers | Queued | Claimed | Distinct | In-app | Mock calls | Duplicate calls | Duplicate rows | Accepted | Retry | Failed |
|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|
| 2 | 1 | 1 | 1 | 0 | 1 | 0 | 0 | 1 | 0 | 0 |
| 2 | 10 | 10 | 10 | 5 | 5 | 0 | 0 | 8 | 1 | 1 |
| 2 | 50 | 50 | 50 | 25 | 25 | 0 | 0 | 48 | 1 | 1 |
| 5 | 1 | 1 | 1 | 0 | 1 | 0 | 0 | 1 | 0 | 0 |
| 5 | 10 | 10 | 10 | 5 | 5 | 0 | 0 | 8 | 1 | 1 |
| 5 | 50 | 50 | 50 | 25 | 25 | 0 | 0 | 48 | 1 | 1 |
| 10 | 1 | 1 | 1 | 0 | 1 | 0 | 0 | 1 | 0 | 0 |
| 10 | 10 | 10 | 10 | 5 | 5 | 0 | 0 | 8 | 1 | 1 |
| 10 | 50 | 50 | 50 | 25 | 25 | 0 | 0 | 48 | 1 | 1 |

### Evidence boundary

Synthetic auth.users triggered profile creation. Supabase JS built real named RPC requests. The local transport substituted psql for HTTP/PostgREST. Scheduled GET and manual POST handlers ran with injected local admin and mocked provider. The lifecycle test used authenticated RLS SQL to retrieve, count and mark read, repeated enqueue without extra dispatch, then forced a scheduled retry due and verified recovery with the same key. Missing email was simulated because profile email is non-null. The browser suite separately exercised the existing notification center. Hosted PostgREST, Vercel scheduling and real provider delivery remain staging checks.

[Individual TC-001–TC-045 evidence](P2-T07-F1-C1-test-evidence.csv) maps actual names and assertions. The [event inventory](P2-T07-F1-event-matrix.csv) preserves the first 25 entries and adds 11 supplied definitions. The classification column is the C1 workflow review. The earlier status column records F1 history. Intended audiences and occurrence requirements are design guidance, not approvals. EVT-026/028/029/035 overlap existing status, submission or broadcast events. Do not emit both aliases. EVT-027 selected has no exact status, EVT-030 lacks a distinct assignment operation, and EVT-036 only has a college-scoped subset. Existing read operations and direct announcements do not prove outbox wiring.

## Acceptance criteria

| ID | Criterion | Local status | Evidence |
|---|---|---|---|
| AC-01 | Concrete repository | PASS | SupabaseNotificationOutboxRepository and TC-001/010/011 |
| AC-02 | Durable enqueue | PASS | TC-002 and PG16 storage |
| AC-03 | Claim integration | PASS | TC-010 to 013 and service_role calls |
| AC-04 | Occurrence identity | PASS | TC-003 and 004 |
| AC-05 | Duplicate prevention | PASS | TC-003/005/006 concurrent inserts |
| AC-06 | In-app delivery | PASS | TC-014 and TC-045 |
| AC-07 | In-app replay safety | PASS | TC-015 and 016 |
| AC-08 | Mock email | PASS | TC-017 and 045 |
| AC-09 | Noop classification | PASS | TC-018 and local command |
| AC-10 | Worker execution | PASS | TC-035 real GET and POST handlers plus local invocation |
| AC-11 | Scheduling readiness | PASS | Inactive example and plan restrictions in runbook section 2 |
| AC-12 | Authorization | PASS | TC-035 to 037 |
| AC-13 | Ownership | PASS | TC-025 and 026 |
| AC-14 | Lease expiry | PASS | TC-027 and 028 |
| AC-15 | Retries | PASS | TC-020/022/023/024 and deterministic schedule unit tests |
| AC-16 | Permanent failures | PASS | TC-021 |
| AC-17 | Concurrency | PASS | TC-029 and 030 across nine cases |
| AC-18 | Database permissions | PASS | TC-038 to 040 |
| AC-19 | Interrupted delivery | PASS | TC-015/028/031/032 |
| AC-20 | Synthetic lifecycle | PASS | TC-041 to 045 plus TC-017/020 |
| AC-21 | Existing regressions | PASS | 226 regular + 48 database + 51 browser |
| AC-22 | TypeScript and lint | PASS | Both exit 0 |
| AC-23 | Build | PASS | 62 static pages and dynamic worker route |
| AC-24 | Playwright | PASS | 51 passed with natural exit |
| AC-25 | Documentation | PASS | Runbook plus 36 event rows and 45 case mappings |

## Handoff

Recommend local infrastructure acceptance and PM review before C2. Resolve event aliases, recipient policy, durable source versions and missing templates before enabling producers. Verify provider behavior, PostgREST schema exposure, RLS grants, scheduler authorization and alerting in approved staging. BUG-032 remains open.

Final branch and HEAD unchanged. Grouped status has 44 modified files and 66 untracked entries. Tracked cumulative diff +4013 / −694 includes prior work and excludes untracked files. No historical migration edits.

## Appendix · Initial Git status and migration inventory

```text
 M .env.example
 M .gitignore
 M README.md
 M docs/api-documentation.md
 M docs/architecture.md
 M docs/database-schema.md
 M docs/development-progress.md
 M docs/security.md
 M eslint.config.mjs
 M package-lock.json
 M package.json
 M playwright.config.ts
 M src/app/(dashboard)/dashboard/courses/page.tsx
 M src/app/(public)/courses/[slug]/page.tsx
 M src/modules/assessments/repositories/assessments.repository.ts
 M src/modules/assessments/schemas/assessments.schema.ts
 M src/modules/assessments/services/assessments.service.ts
 M src/modules/assessments/types/assessments.types.ts
 M src/modules/courses/components/CourseDetailView.tsx
 M src/modules/courses/components/InstructorCoursesWorkspace.tsx
 M src/modules/courses/schemas/courses.schema.ts
 M src/modules/courses/services/courses.service.ts
 M src/modules/enrollments/components/MyLearningWorkspace.tsx
 M src/modules/enrollments/repositories/enrollments.repository.ts
 M src/modules/enrollments/services/enrollments.service.ts
 M src/modules/enrollments/types/enrollments.types.ts
 M src/modules/notifications/components/NotificationsCenter.tsx
 M src/modules/notifications/services/notifications.service.ts
 M src/modules/payments/__tests__/payments.service.test.ts
 M src/modules/payments/repositories/payments.repository.ts
 M src/modules/payments/schemas/payments.schema.ts
 M src/modules/payments/services/payments.service.ts
 M src/modules/payments/types/payments.types.ts
 M src/modules/students/components/StudentOnboardingWizard.tsx
 M src/shared/lib/env.ts
 M src/shared/lib/payments/razorpay.adapter.ts
 M src/shared/lib/payments/types.ts
 M src/shared/lib/video/mux.adapter.ts
 M src/shared/lib/video/types.ts
 M src/tests/security/rbac-and-isolation.test.ts
 M tsconfig.json
?? debug.log
?? docs/remediation/
?? src/app/api/v1/assessments/[assignmentId]/submission/
?? src/app/api/v1/assessments/submissions/[submissionId]/file/
?? src/app/api/v1/courses/[courseId]/lessons/
?? src/app/api/v1/enrollments/[courseId]/lessons/[lessonId]/progress/
?? src/app/api/v1/payments/status/
?? src/app/api/v1/payments/verify/
?? src/modules/assessments/__tests__/assessments.db.test.ts
?? src/modules/assessments/__tests__/assignment-deadline.test.ts
?? src/modules/assessments/__tests__/instructor-assignment-management.test.ts
?? src/modules/assessments/__tests__/student-grades-feedback.test.ts
?? src/modules/assessments/components/
?? src/modules/assessments/lib/
?? src/modules/courses/__tests__/course-authoring.test.ts
?? src/modules/courses/__tests__/course-detail-checkout-ui.test.tsx
?? src/modules/courses/__tests__/courses.db.test.ts
?? src/modules/courses/__tests__/protected-video-playback.test.ts
?? src/modules/courses/components/InstructorCurriculumPanel.tsx
?? src/modules/enrollments/__tests__/lesson-progress.db.test.ts
?? src/modules/enrollments/__tests__/video-player-utils.test.ts
?? src/modules/enrollments/components/LessonVideoPlayer.tsx
?? src/modules/notifications/__tests__/notification-outbox.db.test.ts
?? src/modules/notifications/__tests__/notification-outbox.service.test.ts
?? src/modules/notifications/services/notification-outbox.service.ts
?? src/modules/payments/__tests__/payments.checkout.service.test.ts
?? src/modules/payments/__tests__/payments.order-coordination.db.test.ts
?? src/modules/payments/__tests__/payments.order-coordination.e2e-db.test.ts
?? src/modules/payments/__tests__/payments.order-coordination.service.test.ts
?? src/modules/payments/__tests__/payments.settlement.db.test.ts
?? src/modules/payments/__tests__/razorpay-checkout.test.ts
?? src/modules/payments/components/
?? src/modules/payments/lib/
?? src/shared/lib/email/__tests__/
?? src/shared/lib/email/templates.ts
?? src/shared/lib/video/__tests__/
?? supabase/migrations/20261226000001_bug017_atomic_payment_settlement.sql
?? supabase/migrations/20261226000002_bug017_c1_reconciliation_hardening.sql
?? supabase/migrations/20261226000003_bug007_order_coordination.sql
?? supabase/migrations/20261226000004_bug022_lesson_progress_resume.sql
?? supabase/migrations/20261226000005_bug032_notification_outbox.sql
?? tests/db/
?? tests/e2e/adaptive-hls-lifecycle.spec.ts
?? tests/e2e/adaptive-hls-player.spec.ts
?? tests/e2e/adaptive-hls-renewal.spec.ts
?? tests/e2e/adaptive-hls-resume.spec.ts
?? tests/e2e/assignment-deadline.spec.ts
?? tests/e2e/course-authoring.spec.ts
?? tests/e2e/global-setup.ts
?? tests/e2e/global-teardown.ts
?? tests/e2e/grading-consistency.spec.ts
?? tests/e2e/instructor-assignments.spec.ts
?? tests/e2e/onboarding-and-notifications.spec.ts
?? tests/e2e/paid-checkout.spec.ts
?? tests/e2e/protected-video.spec.ts
?? tests/e2e/student-grades-feedback.spec.ts
?? tests/e2e/video-learning-player.spec.ts
?? tests/fixtures/

20261203000001_phase1_core_rls.sql
20261203000002_phase2_auth_triggers.sql
20261203000003_phase3_colleges_students_storage.sql
20261203000004_phase4_lms_core.sql
20261203000005_phase5_payments_certificates.sql
20261203000006_phase6_projects_career.sql
20261203000007_phase7_community_notifications_analytics.sql
20261226000001_bug017_atomic_payment_settlement.sql
20261226000002_bug017_c1_reconciliation_hardening.sql
20261226000003_bug007_order_coordination.sql
20261226000004_bug022_lesson_progress_resume.sql
20261226000005_bug032_notification_outbox.sql
```
