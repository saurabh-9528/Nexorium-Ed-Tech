# P2-T07-F1-C2 · Business Event Integration & Verification

**Task:** P2-T07-F1-C2 (Parent: P2-T07-F1)  
**Bug ID:** BUG-032  
**Date:** 2026-12-26  
**Verdict:** **A. ALL CURRENTLY SUPPORTED BUSINESS EVENTS LOCALLY INTEGRATED**

> BUG-032 remains **open** pending remaining email templates (`P2-T07-F1-C3`), founder policy decisions, authorization dependencies (`BUG-029`, `BUG-037`), and approved staging/production rollout. No real emails were sent, no historical migrations were modified, and no commit/push/deploy occurred.

---

## 1. Summary of Changes

### 1.1 Forward-Only Migration (`14` total migrations)
- `supabase/migrations/20261226000007_bug032_event_recipients.sql`
  - Adds `public.list_notification_recipients_by_role(p_roles text[], p_college_id uuid DEFAULT NULL, p_limit integer DEFAULT 100, p_offset integer DEFAULT 0)` (`SECURITY DEFINER`, `SET search_path = ''`, `service_role` only).
  - Adds `public.list_course_enrolled_student_ids(p_course_id uuid, p_limit integer DEFAULT 100, p_offset integer DEFAULT 0)` (`SECURITY DEFINER`, `SET search_path = ''`, `service_role` only).
  - Excludes inactive and suspended profiles, enforces tenant scoping for `college_admin`, deduplicates recipients, and bounds fan-out queries to `1..100` rows per page.
  - Preserves all historical migrations (`000001`–`000006`), existing outbox rows, notifications, financial records, enrollments, assignments, grades, and lesson progress.

### 1.2 Reusable Typed Event Producers (`src/modules/notifications/events/`)
- `notification-producers.ts`: shared safe emitter (`emitEventSafely`), bounded pagination collector (`collectBoundedRecipients`, max 10 pages / 1,000 recipients per synchronous call), `safeLine`, `safeRef`, `formatInrFromPaise`, and injectable `BusinessEventProducerDeps`.
- Domain modules: `account.events.ts`, `student.events.ts`, `college.events.ts`, `enrollment.events.ts`, `payment.events.ts`, `assessment.events.ts`, `certificate.events.ts`, `career.events.ts`, `project.events.ts`, `index.ts`.
- Added `"certificate.status_changed": ["certificate"]` to `src/modules/notifications/services/notification-content.ts`.

### 1.3 Real Business Service Wiring (9 modules)
| Module / Service | Wired Events |
| :--- | :--- |
| `src/modules/auth/services/auth.service.ts` | `EVT-001` (`auth.account.welcome`) |
| `src/modules/students/services/students.service.ts` | `EVT-004` (`verification.submitted`), `EVT-005` (`verification.approved`), `EVT-006` (`verification.rejected`) |
| `src/modules/colleges/services/colleges.service.ts` | `EVT-008` (`college.request.submitted`), `EVT-009` (`college.request.approved`), `EVT-010` (`college.request.rejected`) |
| `src/modules/courses/services/courses.service.ts` | `EVT-013` (`course.published` on non-published → `published` only) |
| `src/modules/enrollments/services/enrollments.service.ts` | `EVT-011` (`enrollment.activated` free) |
| `src/modules/payments/services/payments.service.ts` | `EVT-012` (`enrollment.activated` paid), `EVT-015` (`payment.captured.settled`), `EVT-016` (`payment.failed` only when `orderStatus === "failed"`), `EVT-017` (`payment.reconciliation_required` admins only) |
| `src/modules/assessments/services/assessments.service.ts` | `EVT-018` (`assignment.published`), `EVT-019` (`assignment.submitted`), `EVT-020` (`assignment.graded`), `EVT-021` (`assignment.resubmission_requested`) |
| `src/modules/certificates/services/certificates.service.ts` | `EVT-022` (`certificate.issued`), `EVT-023` (`certificate.status_changed`) |
| `src/modules/internships/services/internships.service.ts` | `EVT-024`, `EVT-025`, `EVT-026`, `EVT-028`, `EVT-029` |
| `src/modules/projects/services/projects.service.ts` | `EVT-031` (join only), `EVT-032`, `EVT-033`, `EVT-034` |

### 1.4 Consistency & Failure Isolation Model
- **Failure-isolated outbox calls:** Business services emit via `emitEventSafely` after the authoritative state transition succeeds. A temporary notification/outbox error logs a structured warning (`[NOTIFICATION_EVENT_ENQUEUE_FAILED]`) and never reverses a committed payment settlement, enrollment, grade, or verification decision.
- **No false success events:** Order creation and `verifyCheckoutPayment` emit no payment success notifications. Duplicate webhooks (`already_processed`), late `payment.failed` on already-paid orders, already-enrolled returns, pending college duplicates, unchanged application statuses, stale grading conflicts, and already-revoked certificates emit zero notifications.
- **Atomic settlement preserved:** `public.process_razorpay_payment_webhook` was **not** modified.
- **Deterministic occurrence IDs:** Zero `Date.now()` or random UUIDs in business service producers. Project milestone submission/review versions use persisted `updatedAt`.

---

## 2. Fresh Verification Results

| Gate | Command / Run | Result |
| :--- | :--- | :--- |
| TypeScript | `npm run typecheck` | Exit `0` |
| ESLint | `npm run lint` | Exit `0` |
| Regular unit/service tests (DB env unset) | `npm test` | Exit `0` — `42 passed \| 9 skipped (51)` files; **`245 passed \| 73 skipped (318)`** tests |
| Disposable PG16 regression (14 migrations) | `vitest run db.test.ts` (excl. worker & C2) | `REG_DB_EXIT=0` — `7 passed (7)` files; **`48 passed (48)`** tests |
| Disposable PG16 worker suite (14 migrations) | `notification-worker.db.test.ts` | `WORKER_DB_EXIT=0` — `1 passed (1)` file; **`20 passed (20)`** tests |
| Disposable PG16 C2 business events & concurrency | `business-events.db.test.ts` | `EVENTS_DB_EXIT=0` — `1 passed (1)` file; **`5 passed (5)`** tests (incl. 2/5/10 concurrent calls, tenant isolation, admin-only reconciliation) |
| PG16 upgrade fixture (`12 → 13 → 14`) | `bug032-upgrade.sql` + `000007` | `UPGRADE_13_EXIT=0`, `UPGRADE_14_EXIT=0` |
| Production build | `npm run build` | Exit `0` — `62/62` static pages |
| Playwright E2E | `npm run test:e2e -- --workers=2` | `E2E_EXIT=0` — **`51/51`** passed, natural exit (`PID_FILE_EXISTS=False`) |
| **Total unique freshly executed tests** | `245 + 48 + 20 + 5 + 51` | **`369`** passing (baseline `357`, `+12` new) |

Disposable PG16 clusters were stopped and removed (`DATA_DIR_EXISTS=False`).

---

## 3. Deliverables & Companion Files

- [Event Matrix (36 unique canonical IDs)](P2-T07-F1-event-matrix.csv)
- [Event Evidence CSV](P2-T07-F1-C2-event-evidence.csv)
- [Connected Workflow Evidence CSV (WF-A..WF-J)](P2-T07-F1-C2-workflow-evidence.csv)
- [Founder Decisions Required](P2-T07-F1-C2-founder-decisions.md)
- `supabase/migrations/20261226000007_bug032_event_recipients.sql`
- `src/modules/notifications/events/*.ts`
- `src/modules/notifications/__tests__/business-events.service.test.ts`
- `src/modules/notifications/__tests__/business-events.db.test.ts`
