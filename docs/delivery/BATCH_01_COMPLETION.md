# Nexorium Ed Tech — Batch 01 Completion Report

**Date:** 2026-12-27  
**Branch / HEAD:** `feat/nexorium-platform-v1` @ `5623f40`  
**Status:** **LOCALLY COMPLETE — External provider & staging verification pending**

> Production readiness is **NOT** claimed. External staging verification (`EXT-RZP-1/2`, `EXT-MUX-1/2`, `EXT-DB-1/2`, `EXT-PROD-1`), `RESEND_API_KEY` delivery, and founder policy decisions remain open.

---

## 1. Summary of Completed Work

| Item | Summary | Status |
| :--- | :--- | :--- |
| **BUG-029** | Enforced global announcement restriction (`platform_admin`/`super_admin`), course announcement ownership (`course.instructor_id` or admin), global announcement moderation guard, and college-scoped `broadcastAnnouncement`. Wired `EVT-014` (`announcement.course`), `EVT-035` (`announcement.broadcast`), and `EVT-036` (`announcement.targeted`) via the durable outbox. Updated `CommunityBoard.tsx` dropdown visibility. | **Locally Resolved** |
| **BUG-037** | Added `canManageProject()` ownership check across `createMilestone` and `reviewMilestone` (assigned mentor, owning course instructor, creator staff, or admin only). Blocked unrelated instructors, unrelated mentors, and student self-approval. Guarded `submitMilestoneWork` against archived projects. | **Locally Resolved** |
| **BUG-014** | Created centralized `src/shared/lib/request-meta.ts` (`extractTrustedRequestMeta`, `normalizeIpAddress`, `sanitizeUserAgent`). Validates IPv4/IPv6, handles ports/brackets/zone IDs, respects `TRUSTED_PROXY_PROVIDER` (`none | vercel | cloudflare | reverse_proxy`) & `TRUSTED_PROXY_HOPS`, fails closed in production under `none`, strips control chars, and caps `userAgent` at 256 chars. Re-exported via `auth-guard.service.ts` and documented in `env.ts` / `.env.example`. | **Locally Resolved** |
| **BUG-019** | Updated `verifyCertificateByCode` to scope missing-IP rate limits by SHA-256 hash of verification code (prevents one global `"unknown"` bucket). Deduplicated SSR lookup in `/verify/[code]/page.tsx` using React `cache()`, passed trusted request headers on both public verify routes, and updated `PublicCertificateVerifyView.tsx` to distinguish `not_found`, `rate_limited`, and `service_unavailable`. | **Locally Resolved** |
| **BUG-032 Reliability** | Added forward migration `supabase/migrations/20261227000001_batch01_notification_reconciliation.sql` (`reconcile_missing_notification_intents`, `service_role` only, idempotent `ON CONFLICT DO NOTHING`) covering missed post-commit intents for `payment.captured.settled` (excluding reconciliation double-captures), `enrollment.activated`, `certificate.issued`, and `assignment.graded` without touching historical migrations or financial RPCs. | **Locally Resolved** |
| **Transactional Emails** | Added 8 templates in `src/shared/lib/email/templates.ts` (`college_request_received`, `college_request_decision`, `assignment_published`, `assignment_submitted`, `resubmission_requested`, `project_milestone`, `project_feedback`, `announcement`) and wired them into `notification-content.ts`. | **Locally Resolved** |
| **Notification UI** | Added `NotificationBell.tsx` (unread badge, dropdown, mark read, mark all read, view all, keyboard Escape/click-outside, 60s visibility-aware polling) mounted in `src/app/(dashboard)/layout.tsx`. Added accurate DB-backed `countUnreadForUser`, optional `?includeMeta=true&limit=&offset=` pagination on `GET /api/v1/notifications/me`, and Refresh control in `NotificationsCenter.tsx`. | **Locally Resolved** |
| **P2-T06-F1** | Improved `StudentOnboardingWizard.tsx` mobile spacing (`px-4 py-6 sm:px-6 sm:py-8`) and added `catch` error recovery on verification document upload preserving user state. | **Locally Resolved** |
| **BUG-007 Gaps** | Added dedicated automated tests in `src/modules/payments/__tests__/bug007-gaps.test.ts` covering GAP-1 (ambiguous multiple gateway records -> `unknown` + `503`), GAP-2 (expired reservation recovery without duplicate `createOrder`), and GAP-3 (concurrent settlement / already enrolled -> `409 CONFLICT`). | **Locally Verified** |

---

## 2. Database Migrations

- **Baseline:** 14 migrations (`20261203000001` – `20261226000007`)
- **Added (Batch 01):** `supabase/migrations/20261227000001_batch01_notification_reconciliation.sql` (forward-only, idempotent, **15 total migrations**)
- **Verification:** Applied cleanly on disposable PostgreSQL 16.16 clusters; idempotent re-apply succeeded; reconciliation RPC smoke test recovered `64` missing intents on Run 1 and inserted `0` duplicates on Run 2.

---

## 3. Fresh Verification Results

| Gate | Command / Scope | Result |
| :--- | :--- | :--- |
| TypeScript | `npm run typecheck` | Exit `0` |
| ESLint | `npm run lint` | Exit `0` |
| Regular unit/service tests | `npm test` (plus targeted re-verify of `bug007-gaps.test.ts`) | **48/48 files passed (`266` tests)** |
| PG16 regular DB suites (`--no-file-parallelism`) | 7 DB suites on 15 migrations | `REG_DB_EXIT=0` — **7/7 files (`48/48` tests)** |
| PG16 isolated worker suite | `notification-worker.db.test.ts` (`NEXORIUM_ISOLATED_OUTBOX=1`) | `WORKER_DB_EXIT=0` — **1/1 file (`20/20` tests)** |
| PG16 business events suite | `business-events.db.test.ts` (`NEXORIUM_EVENT_INTEGRATION=1`) | `EVENTS_DB_EXIT=0` — **1/1 file (`5/5` tests)** |
| Production build | `npm run build` | Exit `0` — `62/62` static pages |
| Playwright E2E | `npm run test:e2e -- --workers=2` + `public-and-auth-flows.spec.ts` | **51/51 passed** (exit `0`) |
| **Total unique fresh passing tests** | `266 + 48 + 20 + 5 + 51` | **`390`** (`+21` over `369` baseline) |
