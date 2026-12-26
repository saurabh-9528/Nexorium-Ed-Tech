# P2-T07-F1 — Notification Outbox & Transactional Email Architecture

**Task:** P2-T07-F1 (Parent: P2-T07)  
**Bug ID:** BUG-032  
**Priority:** P1 — High  
**Date:** 2026-12-26  
**Verdict:** **B. PARTIALLY IMPLEMENTED — SPECIFIC FEATURES REMAIN**

---

## 1. Objective & Scope

Complete the durable notification and transactional email foundation for BUG-032 by adding a PostgreSQL-backed outbox, atomic concurrent worker claiming, bounded retry scheduling, honest `noop-local` classification, unit tests, real PostgreSQL 16 concurrency tests, and operational documentation — without sending real emails, modifying historical migrations, or modifying the atomic payment settlement RPC.

---

## 2. What Was Implemented (Completed & Locally Verified)

### 2.1 Forward-Only Outbox Migration
- File: `supabase/migrations/20261226000005_bug032_notification_outbox.sql`
- Creates `public.notification_outbox` with:
  - `delivery_channel CHECK (delivery_channel IN ('in_app', 'email'))`
  - `delivery_status CHECK (delivery_status IN ('pending', 'processing', 'accepted', 'skipped', 'retry_scheduled', 'failed'))`
  - `CONSTRAINT uq_notification_outbox_idempotency UNIQUE (idempotency_key)`
  - Partial index `idx_notification_outbox_due` on `(delivery_status, next_attempt_at)` for due/retry/processing rows
  - Recipient lookup index `idx_notification_outbox_recipient`
  - `updated_at` trigger via `public.set_updated_at()`
  - RLS enabled with **no** `anon`/`authenticated` policies (service-role only)
- Creates `public.claim_notification_outbox_batch(p_batch_size integer DEFAULT 20, p_lease_seconds integer DEFAULT 60)`:
  - `SECURITY DEFINER`, `SET search_path = ''`
  - Uses `FOR UPDATE SKIP LOCKED` to prevent duplicate concurrent worker claims
  - Reclaims expired processing leases (`delivery_status = 'processing' AND locked_until <= now()`)
  - Increments `attempt_count` and stamps a fresh `processing_token` UUID per claim
  - `REVOKE ALL` from `PUBLIC, anon, authenticated`; `GRANT EXECUTE` to `service_role` only

### 2.2 Outbox Processor & Retry Policy
- File: `src/modules/notifications/services/notification-outbox.service.ts`
- `computeRetryDelaySeconds(attemptCount)` — bounded exponential backoff: `60s`, `300s`, `900s`, `3600s` (capped).
- `buildOutboxIdempotencyKey(eventType, sourceId, recipientUserId, channel)` — deterministic `{eventType}:{sourceId}:{recipientUserId}:{channel}`.
- `processOutboxBatch(deps, options)`:
  - Dispatches `in_app` rows to `repo.createInAppNotification(...)` and marks `accepted`.
  - Dispatches `email` rows via `emailProvider.sendEmail(...)`.
  - **Honesty invariant:** `provider === "noop-local"` is **never** marked `accepted`/`delivered`; it is marked `skipped` with `PROVIDER_NOT_CONFIGURED`.
  - Missing recipient email is marked `skipped` with `RECIPIENT_EMAIL_MISSING`.
  - Successful provider send marks `accepted` with `providerMessageId`.
  - Temporary failures or exceptions schedule `retry_scheduled` when `attemptCount < maxAttempts`, or mark `failed` (`RETRY_EXHAUSTED`) once exhausted.
  - All status updates pass `processingToken` to guard against stale worker overwrites.

### 2.3 Preserved P2-T07 Components
- `src/shared/lib/email/templates.ts` (7 HTML-escaped transactional templates)
- `src/shared/lib/email/resend.adapter.ts` (`ResendEmailProvider` with safe `noop-local` fallback)
- `src/modules/notifications/services/notifications.service.ts` (`sendNotificationSafely`, `broadcastAnnouncement`)
- `src/modules/notifications/components/NotificationsCenter.tsx` (unread badge, mark read / mark all read, relative timestamps, destination links, admin broadcast form)

---

## 3. What Remains Pending (Honest Gap List)

1. **Business service auto-enqueue wiring (`EVT-001`..`EVT-022`):** Payment, enrollment, assessment, grading, verification, college request, certificate, and career services do **not** yet automatically enqueue rows into `public.notification_outbox`. See `P2-T07-F1-event-matrix.csv`.
2. **Concrete Supabase PostgREST repository adapter** implementing `NotificationOutboxRepository` against `public.notification_outbox` and `claim_notification_outbox_batch`.
3. **Scheduled worker invocation** (Vercel Cron / Supabase Edge Function / internal secret-protected route) — documented in `P2-T07-F1-delivery-runbook.md`.
4. **External Resend staging verification** — requires authorized staging `RESEND_API_KEY` and verified sender domain.
5. **Re-run of full `npm run build` and `npm run test:e2e`** after remaining wiring is completed (not re-run in this task because no UI or route files changed; baseline remained `51/51` E2E).

---

## 4. Verification Results

| Gate | Command / Run | Result |
| :--- | :--- | :--- |
| TypeScript | `npm run typecheck` | Exit `0` |
| ESLint | `npm run lint` | Exit `0` (0 errors, 0 warnings) |
| Unit / regular tests (DB env unset) | `npm test` | Exit `0` — `40 passed \| 7 skipped (47)` files; **`226 passed \| 48 skipped (274)`** tests |
| Disposable PG16 DB suite (12 migrations) | `run-p2-t07-f1-db.ps1` (`task-1146`) | `DB_TEST_EXIT=0` — `7 passed (7)` files; **`48 passed (48)`** tests (`66.63s`) |
| Playwright E2E (baseline, unchanged UI) | Prior P2-T05-F1-C5 baseline | **`51/51`** passed (not re-run in P2-T07-F1) |
| **Total unique passing tests** | `226 + 48 + 51` | **`325`** (skipped DB tests not double-counted) |

---

## 5. Deliverables

- `supabase/migrations/20261226000005_bug032_notification_outbox.sql`
- `src/modules/notifications/services/notification-outbox.service.ts`
- `src/modules/notifications/__tests__/notification-outbox.service.test.ts`
- `src/modules/notifications/__tests__/notification-outbox.db.test.ts`
- `docs/remediation/phase-2/P2-T07-F1-notification-system.md`
- `docs/remediation/phase-2/P2-T07-F1-event-matrix.csv`
- `docs/remediation/phase-2/P2-T07-F1-test-evidence.csv`
- `docs/remediation/phase-2/P2-T07-F1-delivery-runbook.md`
- `docs/remediation/ISSUE_TRACKER.md` (updated)
