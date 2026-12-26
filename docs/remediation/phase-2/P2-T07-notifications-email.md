# P2-T07 — Notification Center & Transactional Email Templates (BUG-032)

- **Phase:** 2 — Fast-Track Batch 2
- **Task ID:** P2-T07
- **Bug ID:** BUG-032
- **Priority:** P1 — High
- **Branch / HEAD:** `feat/nexorium-platform-v1` @ `5623f4087a1ccd3fb2e5148e24cb954eb1c387a2`
- **Status:** **PARTIALLY RESOLVED (templates, safe dispatch & UI complete; event wiring into every module + durable DB retry queue pending)**
- **Production Readiness:** NOT READY / Production deployment NOT AUTHORIZED

## 1. Implementation Summary

- **Created `src/shared/lib/email/templates.ts`:** 7 responsive HTML + plain-text transactional email templates with strict `escapeHtml(...)` XSS protection:
  1. `buildWelcomeEmail`
  2. `buildVerificationDecisionEmail` (approved / rejected)
  3. `buildEnrollmentConfirmationEmail`
  4. `buildPaymentConfirmationEmail`
  5. `buildAssignmentGradedEmail`
  6. `buildCertificateIssuedEmail`
  7. `buildApplicationStatusEmail`
- **Updated `src/modules/notifications/services/notifications.service.ts`:** Added optional `emailHtml` / `emailText` passthrough to `sendNotification` and added non-blocking `sendNotificationSafely` wrapper ensuring notification/email delivery failures never roll back or break committed business operations.
- **Updated `src/modules/notifications/components/NotificationsCenter.tsx`:** Added unread count badge, per-notification `Mark Read` action, disabled button states during updates, destination link navigation (`actionUrl`), relative timestamps, `try/catch` error handling, and empty-filter state.

No real emails were sent; `ResendEmailProvider` continues to fall back cleanly to `noop-local` when `RESEND_API_KEY` is unconfigured. Zero new database migrations required.

## 2. Verification Results

- `src/shared/lib/email/__tests__/templates-and-notifications.test.ts` (4 tests) — all 7 templates, XSS escaping, `noop-local` fallback, HTML/text dispatch, and `sendNotificationSafely` failure swallowing.
- `tests/e2e/onboarding-and-notifications.spec.ts` — unread badge, single mark-read, unread-only empty state, zero horizontal overflow at `360px` & `1440px`.
- Screenshots saved under `docs/remediation/phase-2/evidence/P2-T07/` (`notifications-360.png`, `notifications-1440.png`).

## 3. Event Coverage & Remaining Follow-Ups

- **Implemented & ready (reusable templates + safe service):** Welcome, Verification approved/rejected, Enrollment confirmation, Payment confirmation, Assignment graded, Certificate issued, Application status update, plus existing Admin Announcements (`broadcastAnnouncement`).
- **Pending wiring / deployment infrastructure:** Calling `sendNotificationSafely` inside every individual business service (kept untouched in P2-T07 to avoid regressing Phase 1 payment settlement or P2-T01..P2-T04), durable DB-backed outbox/dedupe key column + scheduled retry worker, and live Resend staging domain verification.
- **Real quality gates (shared with P2-T06):** `typecheck` exit `0`, `lint` exit `0`, `npm test` exit `0` (`220 passed | 46 skipped (266)`), clean `build` exit `0` (`62/62` static pages), `test:e2e` exit `0` (`46 passed (1.0m)`, `LISTENING_3000=0`). Database suite preserved at `46/46` from P2-T04 (no DB schema/settlement changes).
