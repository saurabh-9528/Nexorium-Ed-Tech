# P1-T02 — BUG-001: Complete Razorpay Standard Checkout Integration

| Field | Value |
| :--- | :--- |
| Bug ID | BUG-001 |
| Task ID | P1-T02 |
| Priority | P0 — Critical |
| Phase | Remediation Phase 1 — Critical Bug Resolution |
| Status | **IMPLEMENTED AND LOCALLY VERIFIED** (Pending Razorpay test-mode & staging verification / PM Review) |
| Date | 2026-12-26 |
| Branch / Base commit | `feat/nexorium-platform-v1` @ `5623f4087a1ccd3fb2e5148e24cb954eb1c387a2` (all work uncommitted) |
| Tracker | [ISSUE_TRACKER.md](../ISSUE_TRACKER.md) |
| Related reports | [P1-T01-payment-settlement.md](P1-T01-payment-settlement.md), [P1-T01-C1-final-hardening.md](P1-T01-C1-final-hardening.md) |

---

## 1. Executive Summary

Previously, paid course enrollment in `CourseDetailView.tsx` stopped after creating a payment order without loading or opening Razorpay Standard Checkout, verifying the checkout response, or synchronizing enrollment status.

P1-T02 completes the client-side and server-side Razorpay Standard Checkout workflow while preserving all P1-T01 and P1-T01-C1 atomic webhook settlement, reconciliation, idempotency, and enrollment-protection mechanisms:

- **Checkout script manager & controller (`src/modules/payments/lib/razorpay-checkout.ts`):** SSR-safe loader for `https://checkout.razorpay.com/v1/checkout.js` with duplicate-injection prevention, timeout, error cleanup, and retry support; framework-agnostic `CheckoutController` handling single-flight order creation, modal open, success/failure/dismissal callbacks, verification hand-off, bounded status polling, page-refresh resume, and safe retry.
- **Checkout UI (`src/modules/payments/components/PaidCourseCheckout.tsx`):** Integrated into `CourseDetailView.tsx` for eligible paid-course enrollments with INR formatting, accessible status announcements (`role="status" aria-live="polite"`), disabled busy states, safe failure/cancel/delay/reconciliation messaging, manual status refresh, and **Go to My Learning** once enrollment is confirmed.
- **Server-side verification (`POST /api/v1/payments/verify`):** Authenticated (`student`), Zod-validated endpoint verifying Razorpay's documented HMAC-SHA256 `order_id|payment_id` signature against the server-stored `gateway_order_id` and order owner. Verification **never** activates enrollment directly; enrollment remains exclusively webhook-driven via the atomic PostgreSQL RPC (`public.process_razorpay_payment_webhook`).
- **Status synchronization (`GET /api/v1/payments/status`):** Authenticated (`student`) owner-scoped status endpoint returning derived `displayStatus`, `enrolled`, `enrollmentStatus`, `canRetry`, and `checkedAt`.
- **Enriched order session (`POST /api/v1/payments/orders`):** Returns public checkout inputs only (`keyId`, `courseTitle`, `prefill`) alongside the persisted server-priced order; no secrets are ever exposed.

All regular automated tests (159 passed), the 27 DB-backed PostgreSQL payment settlement tests (27/27 passed), `npm run typecheck` (exit 0), `npm run lint` (exit 0), and `npm run build` (exit 0, 62/62 static pages) pass locally. Responsive mocked-checkout screenshots (30 new images across 360px–1440px, 0 horizontal overflows) were captured under `docs/remediation/phase-1/evidence/P1-T02/`. Real Razorpay test-mode hosted checkout and staging webhook verification remain pending external verification.

---

## 2. Original Defect & Root Cause

- **Defect (BUG-001):** Clicking Enroll on a paid course created a server-side Razorpay order but never loaded `checkout.js`, opened the Razorpay modal, handled success/failure/dismissal, verified the checkout signature, or polled for authoritative webhook settlement.
- **Root cause:** Incomplete frontend and API wiring between `CourseDetailView.tsx`, `POST /api/v1/payments/orders`, and the webhook-driven settlement layer (`BUG-017`).

---

## 3. Official Documentation References

- [Standard Web Checkout](https://razorpay.com/docs/payments/payment-gateway/web-integration/standard/integration-steps/) covers options, test payments, payment.failed, modal.ondismiss and server HMAC verification.
- [Create an Order](https://razorpay.com/docs/api/orders/create) specifies currency, amount in subunits and receipt.
- [Payment events](https://razorpay.com/docs/webhooks/payments/) distinguishes capture from authorization.
- [Webhook validation and testing](https://razorpay.com/docs/webhooks/validate-test/) covers separate webhook secrets and test delivery.

---

## 4. Architecture & Files

Initial status was dirty with 16 tracked changes and 13 untracked entries. The tracked edits included .env.example, README, API/database/progress/security docs, CourseDetailView, payment service/repository/schema/types/tests, gateway and environment code, and RBAC tests. Untracked work included debug.log, remediation docs, verify/status routes, checkout components, helpers and tests, the DB suite, tests/db and both settlement migrations. HEAD stopped at order creation. The working tree already contained a partial checkout implementation and tests. The lists below describe cumulative work relative to HEAD.

Additional inspection covered the public course page, courses repository, enrollment service, auth guard, middleware, next.config.ts, shared Button and Alert, gateway adapter, all payment routes, migrations, Playwright and both prior reports. No app CSP directive was found or relaxed. No dependencies were added.

### Files Modified (P1-T02 + preserved P1-T01/P1-T01-C1)
- `src/app/(public)/courses/[slug]/page.tsx`, `docs/api-documentation.md`, `docs/remediation/ISSUE_TRACKER.md`
- `src/modules/courses/components/CourseDetailView.tsx`
- `src/modules/payments/services/payments.service.ts`
- `src/modules/payments/repositories/payments.repository.ts`
- `src/modules/payments/schemas/payments.schema.ts`
- `src/modules/payments/types/payments.types.ts`
- `src/shared/lib/payments/razorpay.adapter.ts`
- `src/shared/lib/payments/types.ts`
- `src/shared/lib/env.ts`
- `.env.example`

### Files Created for P1-T02
- `src/app/api/v1/payments/verify/route.ts`
- `src/app/api/v1/payments/status/route.ts`
- `src/modules/payments/lib/razorpay-checkout.ts`
- `src/modules/payments/components/PaidCourseCheckout.tsx`
- `src/modules/payments/__tests__/razorpay-checkout.test.ts`
- `src/modules/payments/__tests__/payments.checkout.service.test.ts`
- `src/modules/courses/__tests__/course-detail-checkout-ui.test.tsx`
- `docs/remediation/phase-1/evidence/P1-T02/*.png` (30 new mock-*.png captures, 19 other checkout-*.png files excluded from the count)
- `tests/e2e/paid-checkout.spec.ts`
- `docs/remediation/phase-1/P1-T02-razorpay-checkout.md`

### Preserved P1-T01 / P1-T01-C1 Artifacts (Untouched)
- `supabase/migrations/20261226000001_bug017_atomic_payment_settlement.sql`
- `supabase/migrations/20261226000002_bug017_c1_reconciliation_hardening.sql`
- `src/modules/payments/__tests__/payments.settlement.db.test.ts`
- `tests/db/bug017-bootstrap.sql`
- `tests/db/bug017-reconciliation-audit.sql`
- `docs/remediation/phase-1/P1-T01-payment-settlement.md`
- `docs/remediation/phase-1/P1-T01-C1-final-hardening.md`

---

## 5. Complete Payment Workflow

1. Student selects a paid course (`CourseDetailView`).
2. Auth, college verification, published course availability, and existing enrollment gates run on both UI and server (`POST /api/v1/payments/orders`).
3. Client persists a per-course `idempotencyKey` in `sessionStorage` and prevents rapid double-clicks via `SingleFlight` and disabled button state.
4. Server returns an existing open `created` order or creates a new Razorpay order using server-authoritative `price_paise` and `INR`.
5. Client loads `https://checkout.razorpay.com/v1/checkout.js` safely (single injection, timeout, retry on failure, SSR-safe).
6. Razorpay Standard Checkout opens with server `order_id`, `amount`, `currency`, public `key`, course title, `Nexorium Ed Tech` branding, `#0f766e` theme, and optional customer prefill.
7. On `payment.failed` or `modal.ondismiss`, clear student-facing status is shown with a safe retry option.
8. On checkout success callback, client deduplicates duplicate `razorpay_payment_id` callbacks and posts `{ gatewayOrderId, gatewayPaymentId, razorpaySignature }` to `POST /api/v1/payments/verify`.
9. Server verifies order ownership and HMAC-SHA256 signature against the server-stored `gateway_order_id`. It **never** calls `processWebhookEvent` or activates enrollment.
10. Client enters `awaiting_settlement` and polls `GET /api/v1/payments/status` with bounded interval/deadline (`2s` interval, `30s` deadline) until a terminal status (`enrolled`, `reconciliation_required`, `payment_failed`, `order_expired`, `order_refunded`) or timeout (`verification_delayed`).
11. Webhook (`POST /api/v1/webhooks/razorpay`) executes the atomic settlement RPC (`BUG-017`). Once `enrolled`, client updates UI to **Go to My Learning** and refreshes server data.
12. On page refresh during pending payment, `sessionStorage` stores `gatewayOrderId` so `PaidCourseCheckout` automatically resumes status tracking.

---

Session storage is scoped by student and course. It tracks the order reference, callback flag and retry key. Verification and order requests time out after 12 seconds. Status reads have 5-second timeouts, so the final read can extend the polling deadline. Checkout retries are managed by the app. The server checks the course, owner, currency, price, created status and gateway ID again. Invalid signatures cannot unlock a new charge. A failure or expiry after a success callback requires review. A verified callback alone cannot write to the ledger or activate enrollment.

## 6. BUG-007 Remaining Assessment

P1-T02-F1 should reserve the attempt before calling the provider and recover an interrupted gateway-to-database write. A unique local key alone cannot prevent two external calls. Other tabs/devices and unavailable browser storage cannot rely on this tab’s pending flag. A stale created order with a changed price or invalid ID is rejected and may require manual review. No provider expiry is inferred from age.

- Client-side rapid click prevention (`SingleFlight`), persisted `idempotencyKey` across retries, and server-side reuse of open `created` orders (`getOpenOrderForCourse`) are implemented.
- **Remaining backend scope (tracked separately):** No PostgreSQL unique partial index currently enforces a single open `created` order per `(student_id, course_id)` across *concurrent* requests arriving with *different* idempotency keys. Full race-proof BUG-007 resolution requires a forward DB migration + concurrency test suite and is **not** claimed complete under P1-T02.

---

## 7. Configuration Requirements

| Variable | Scope | Purpose |
| :--- | :--- | :--- |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID` | Public (browser) | Optional fallback public Razorpay Key ID (`rzp_test_...` in test mode) for `checkout.js`. Must match `RAZORPAY_KEY_ID`. |
| `RAZORPAY_KEY_ID` | Server-only | Orders API Basic Auth username and session `keyId` source. |
| `RAZORPAY_KEY_SECRET` | Server-only | Orders API Basic Auth password and HMAC-SHA256 checkout signature verification. |
| `RAZORPAY_WEBHOOK_SECRET` | Server-only | HMAC-SHA256 `X-Razorpay-Signature` verification for webhooks. |

Missing server key ID, API secret or webhook secret blocks checkout with HTTP 503. The server key ID takes precedence. No real `.env` files were modified. No credentials were hardcoded or logged. Missing public checkout key results in `config_missing` with a safe unavailable message.

---

## 8. Verification Results

### 8.1 Quality Gates & Build
- `npm run typecheck` — **exit 0**
- `npm run lint` — **exit 0**
- `npm run build` — **exit 0** (62/62 static pages; `/api/v1/payments/verify`, `/api/v1/payments/status`, `/api/v1/payments/orders`, `/api/v1/webhooks/razorpay`, `/courses/[slug]` built cleanly)

### 8.2 Regular Automated Tests (`npm test`, DB env unset)
- **exit 0**
- **30 passed | 1 skipped (31 files)**
- **159 passed | 27 skipped (186 tests)**
- Key P1-T02 test files:
  - `src/modules/payments/__tests__/razorpay-checkout.test.ts` — 30 passed
  - `src/modules/payments/__tests__/payments.checkout.service.test.ts` — 21 passed
  - `src/modules/courses/__tests__/course-detail-checkout-ui.test.tsx` — 5 passed
  - `src/modules/payments/__tests__/payments.service.test.ts` — 17 passed
  - `src/shared/lib/payments/__tests__/razorpay.adapter.test.ts` — 2 passed
  - `src/tests/security/rbac-and-isolation.test.ts` — 6 passed

### 8.3 Database-Backed Payment Regression Suite
- Disposable PostgreSQL 16 on loopback port 55672, database nx_t02_test. Bootstrap SQL followed by nine migrations in filename order. The unmodified settlement suite passed **27/27, exit 0**, in 72.77 seconds, including rollback, locks, second capture, replay, completed enrollment, progress preservation and read-only reconciliation diagnostics. The cluster was stopped.
- Earlier attempts encountered a sandbox token error and an empty-schema run (exit 1). The passing run used a fresh bootstrapped cluster. The first regular Vitest launch failed to load its config inside the sandbox. A browser fixture type error was corrected before final verification.

### 8.4 Browser verification

Final Chromium result **10/10 passed, exit 0** in 20.4s. All 30 new screenshots passed the width check. The 56 checkout-specific Vitest checks (30 controller/helper, 21 service and 5 UI) are included in the 159 regular passes. No local checks remain blocked. The temporary PostgreSQL directories were removed after shutdown.

`npm run test:e2e -- --workers=2` runs five existing public/auth checks and five mock checkout scenarios. The first fixture failed before render because of browser bundling. The corrected fixture bundles PaidCourseCheckout with installed esbuild, applies built CSS and intercepts all network requests on the fixture page. The fixture uses synthetic responses, including order network interruption, duplicate clicks, keyboard retry, modal dismissal, failure, duplicate callbacks, verification interruption at 360px, delayed settlement, reload and learning access. It does not exercise hosted Razorpay, real authenticated HTTP sessions or live webhook transport.

[Evidence directory](evidence/P1-T02/) contains mock-{360,375,768,1024,1440}-{idle,open,cancel,failed,pending,enrolled}.png. Each capture asserts no horizontal overflow. Older checkout-*.png files are excluded.

### 8.5 External Verification Pending (Razorpay Test-Mode Checklist)
- [ ] Configure `NEXT_PUBLIC_RAZORPAY_KEY_ID`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, and `RAZORPAY_WEBHOOK_SECRET` with Razorpay **test-mode** keys in staging.
- [ ] Run a real Razorpay test-mode transaction end-to-end against hosted `checkout.razorpay.com/v1/checkout.js`.
- [ ] Verify staging webhook delivery (`payment.captured`, `payment.failed`) settles atomically into PostgreSQL.
- [ ] Verify browser CSP headers allow `https://checkout.razorpay.com` if/when CSP headers are introduced.
- [ ] Confirm mobile hosted checkout modal UX on real devices.
- [ ] Obtain PM approval before staging, verify BUG-017 migrations, restrict RPC grants, check capture configuration, HMAC rejection and webhook replay. Production needs separate approval and backup.

---

## 9. TC-001 through TC-035 Coverage Matrix

| TC | Scenario | Coverage / Status |
| :--- | :--- | :--- |
| TC-001 | Eligible student opens checkout | Passed (`course-detail-checkout-ui.test.tsx`, `razorpay-checkout.test.ts`) |
| TC-002 | Unauthenticated student redirected | Passed (`course-detail-checkout-ui.test.tsx`) |
| TC-003 | Unverified student cannot enroll | Passed (`course-detail-checkout-ui.test.tsx`, `payments.checkout.service.test.ts`) |
| TC-004 | Already enrolled student sees learning access | Passed (`course-detail-checkout-ui.test.tsx`, `payments.checkout.service.test.ts`) |
| TC-005 | Free course enrollment remains functional | Passed (`course-detail-checkout-ui.test.tsx`) |
| TC-006 | Payment order creation succeeds | Passed (`payments.checkout.service.test.ts`, `razorpay-checkout.test.ts`) |
| TC-007 | Payment order creation fails | Passed (`payments.checkout.service.test.ts`, `razorpay-checkout.test.ts`) |
| TC-008 | Checkout script loads successfully | Passed (`razorpay-checkout.test.ts`) |
| TC-009 | Checkout script loading fails | Passed (`razorpay-checkout.test.ts`) |
| TC-010 | Checkout script loading timeout | Passed (`razorpay-checkout.test.ts`) |
| TC-011 | Duplicate script injection prevented | Passed (`razorpay-checkout.test.ts`) |
| TC-012 | Multiple rapid clicks handled | Passed (`razorpay-checkout.test.ts`) |
| TC-013 | Correct order ID supplied to checkout | Passed (`razorpay-checkout.test.ts`) |
| TC-014 | Correct amount and currency displayed | Passed (`razorpay-checkout.test.ts`, `course-detail-checkout-ui.test.tsx`) |
| TC-015 | Successful checkout callback | Passed (`razorpay-checkout.test.ts`) |
| TC-016 | Server-side verification succeeds | Passed (`payments.checkout.service.test.ts`) |
| TC-017 | Invalid checkout verification rejected | Passed (`payments.checkout.service.test.ts`) |
| TC-018 | Invalid order ownership rejected | Passed (`payments.checkout.service.test.ts`) |
| TC-019 | Payment failure handled | Passed (`razorpay-checkout.test.ts`) |
| TC-020 | Checkout dismissal handled | Passed (`razorpay-checkout.test.ts`) |
| TC-021 | Safe payment retry | Passed (`razorpay-checkout.test.ts`) |
| TC-022 | Delayed webhook confirmation | Passed (`razorpay-checkout.test.ts`) |
| TC-023 | Pending verification timeout | Passed (`razorpay-checkout.test.ts`) |
| TC-024 | Manual payment status refresh | Passed (`razorpay-checkout.test.ts`) |
| TC-025 | Confirmed enrollment enables course access | Passed (`razorpay-checkout.test.ts`) |
| TC-026 | Page refresh during pending payment | Passed (`razorpay-checkout.test.ts`) |
| TC-027 | Duplicate success callback | Passed (`razorpay-checkout.test.ts`, `payments.checkout.service.test.ts`) |
| TC-028 | Missing public checkout configuration | Passed (`razorpay-checkout.test.ts`) |
| TC-029 | Network interruption during verification | Passed (`razorpay-checkout.test.ts`) |
| TC-030 | Payment status polling cleanup | Passed (`razorpay-checkout.test.ts`) |
| TC-031 | Expired payment order | Passed (`razorpay-checkout.test.ts`, `payments.checkout.service.test.ts`) |
| TC-032 | Completed enrollment preserved | Passed (`payments.checkout.service.test.ts`, `payments.settlement.db.test.ts`) |
| TC-033 | Payment callback cannot independently enroll | Passed (`payments.checkout.service.test.ts`, `razorpay-checkout.test.ts`) |
| TC-034 | Reconciliation-required status handling | Passed (`payments.checkout.service.test.ts`, `razorpay-checkout.test.ts`) |
| TC-035 | Existing settlement regression | Passed (27/27 `payments.settlement.db.test.ts`) |

## 10. PM handoff

Final Git status on the same branch and HEAD includes 17 tracked modifications (+1438 / −407 relative to HEAD) and 14 untracked entries with directories grouped. This includes earlier work. Git diff whitespace check passed. No commits, pushes, real transactions or deployments occurred. Recommend accepting BUG-001 locally and retaining the external checklist before production closure. P1-T01-CI and P1-T02-F1 remain open.
