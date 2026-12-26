# P1-T01 — BUG-017: Atomic Razorpay Payment Settlement & Enrollment Activation

| Field | Value |
| :--- | :--- |
| Bug ID | BUG-017 |
| Task ID | P1-T01 |
| Priority | P1 |
| Phase | Remediation Phase 1 |
| Status | **Implemented — Local Verification Passed; Pending PM Review / Staging Verification** |
| Date | 2026-12-26 |
| Branch / Base commit | `feat/nexorium-platform-v1` @ `5623f4087a1ccd3fb2e5148e24cb954eb1c387a2` |
| Migrations | `supabase/migrations/20261226000001_bug017_atomic_payment_settlement.sql` (P1-T01) → `20261226000002_bug017_c1_reconciliation_hardening.sql` (P1-T01-C1 corrective) — neither applied to staging/production |
| Corrective follow-up | **P1-T01-C1** — [P1-T01-C1-final-hardening.md](P1-T01-C1-final-hardening.md) (second-capture reconciliation, read-only historical audit, TC-026..TC-035) |

---

## 1. Executive Summary

BUG-017 was confirmed in the Razorpay webhook settlement path: `handleRazorpayWebhook` performed three independent PostgREST writes (ledger insert, order status update, enrollment upsert) with no shared transaction. Any failure between writes could leave a persisted `captured` transaction row and an order not marked `paid` or a student without an enrollment; retries then matched the existing transaction and returned `alreadyProcessed: true` without completing the missing work. The old enrollment upsert could also downgrade a `completed` enrollment to `active`, amount validation only rejected underpayment (`<`) while ignoring currency, and there was no row lock or state guard against concurrent/late events.

The fix introduces a forward-only migration adding:

1. `public.process_razorpay_payment_webhook(...)` — a single PostgreSQL transaction RPC (`SECURITY DEFINER`, `SET search_path = ''`, `EXECUTE` granted only to `service_role`) that locks the order row `FOR UPDATE`, validates amount and currency exactly, deduplicates/conflicts on event/payment IDs, records the ledger row, updates order status, and inserts an enrollment only when none exists.
2. `trg_payment_orders_status_transition` — a trigger enforcing allowed order status transitions so a paid order can never be downgraded by a late `payment.failed` event or any other write.

The payments repository/service were refactored to make one atomic RPC call with strict payload validation and structured outcome mapping to existing `ApiError` contracts. Old split-write repository methods were removed. Unit/service tests and a real PostgreSQL-backed integration suite cover TC-001 through TC-025.

**P1-T01-C1 corrective update (2026-12-26):** PM review identified that a distinct captured payment against an already-paid order was silently acknowledged as `already_processed` with no ledger record. C1 adds forward migration `20261226000002_bug017_c1_reconciliation_hardening.sql` (replaces the RPC, same signature/grants, no schema expansion): distinct captures on paid orders are durably recorded as reconciliation-required ledger rows and return `reconciliation_required` with audit/warning visibility and no automatic refund. C1 also adds the read-only historical audit script `tests/db/bug017-reconciliation-audit.sql` and DB tests TC-026..TC-035 (full suite 27 DB tests). Where this P1-T01 report describes original second-capture behavior, the [P1-T01-C1 report](P1-T01-C1-final-hardening.md) is authoritative.

---

## 2. Issue Identification & Metadata

- **Defect:** Razorpay webhook settlement was non-atomic; enrollment activation could be lost permanently while the ledger indicated payment capture; completed enrollments could be downgraded; amount/currency checks were insufficient; no concurrency serialization; no order state guard.
- **Affected components:**
  - `src/modules/payments/services/payments.service.ts` (`handleRazorpayWebhook`)
  - `src/modules/payments/repositories/payments.repository.ts`
  - `src/modules/payments/types/payments.types.ts`
  - Response contract preserved: `{ processed, alreadyProcessed, eventType }` via `src/app/api/v1/webhooks/razorpay/route.ts` (route unchanged).
- **Database objects involved:** `public.payment_orders`, `public.payment_transactions`, `public.enrollments`, `public.lesson_progress`.
- **Severity:** P1 — paid students could be left without course access after successful payment, and `completed` enrollments could regress.

---

## 3. Scope & Constraints Compliance

| Constraint | Compliance |
| :--- | :--- |
| Fix BUG-017 only; no BUG-001, BUG-016, frontend, or unrelated refactors | Followed. No frontend/UI files or other bug areas touched. |
| No dependency installation | Followed. `package.json`/lockfile unchanged; tests use Node built-ins + existing Vitest and local PostgreSQL CLI binaries. |
| No real credentials, real transactions, or Razorpay API calls | Followed. All tests use mocked gateways/repository or local database fixtures. |
| No production/remote database changes | Followed. Only a disposable local PostgreSQL 16 test cluster on loopback port 55432 was created; existing local clusters were not modified. |
| No commit, push, or deploy | Followed. All changes remain uncommitted in the working tree for PM review. |
| Do not edit historical migrations | Followed. Existing 7 migrations untouched; new migration added with a new timestamp. |
| Isolated disposable local test DB allowed | Used disposable test-only local PostgreSQL 16 clusters under `C:\Users\karti\AppData\Local\Temp\opencode\` (stopped and removed after verification; existing local services untouched). |

---

## 4. Pre-Change Baseline (Repository & Quality Gates)

- Working tree started clean on `feat/nexorium-platform-v1` at `5623f4087a1ccd3fb2e5148e24cb954eb1c387a2`.
- Baseline gates recorded before any edit:
  - `npm run typecheck` — exit 0
  - `npm run lint` — exit 0
  - `npm test` — 27 files passed, 89 tests passed
- Baselines documented in repository docs (pre-remediation): production build `60/60` routes, Playwright E2E `5/5` (E2E not re-run in this task).
- No repository instruction files (`CLAUDE.md`/`AGENTS.md`) were present.

---

## 5. Root Cause Analysis (Code-Level)

Confirmed directly from the pre-fix `handleRazorpayWebhook`:

1. **Three separate PostgREST calls, no transaction boundary:** `recordTransaction(...)` → `updateOrderStatus(order.id, "paid")` → `activateEnrollmentFromPayment(...)`. Each PostgREST request commits independently.
2. **Retry short-circuit amplifies partial failure:** The handler checked `findTransactionByEventOrPaymentId(webhookEventId, gatewayPaymentId)` first and returned `{ processed: true, alreadyProcessed: true }` when found. If step 1 succeeded and step 2 or 3 failed, every Razorpay retry hit the existing transaction row and never repaired the order/enrollment.
3. **Enrollment upsert downgraded state:** `admin.from("enrollments").upsert({... status: "active"}, { onConflict: "student_id,course_id" })` overwrote any existing row, including `completed`, and could reset audit-relevant completion state.
4. **One-sided amount validation, no currency validation:** `capturedAmount = Number(paymentEntity?.amount ?? order.amountPaise)` defaulted to the order amount when missing, and only rejected `capturedAmount < order.amountPaise`. Overpayments were accepted; currency was never compared.
5. **No row locking / concurrency control:** Simultaneous deliveries or a captured event racing a failed event could interleave reads and writes without serialization.
6. **No state-transition guard for failed events:** `payment.failed` checked the stale pre-read `order.status === "created"` before updating, allowing a race where a late failure could overwrite a `paid` status.

---

## 6. Failure Mode & Impact Walkthrough (Pre-Fix)

1. Razorpay sends verified `payment.captured`; `recordTransaction` inserts a `captured` row.
2. Order update or enrollment upsert fails (transient DB/network error, interrupted function, constraint failure).
3. Webhook responds `500`, so Razorpay retries.
4. Retry finds the existing transaction row → responds `200 { processed: true, alreadyProcessed: true }`.
5. Result: payment captured and ledger row present, but order may remain `created` and **student has no enrollment**; no later event repairs it. Conversely, a completed enrollment could be reset to `active`.

---

## 7. Remediation Design Overview

- **Single database transaction:** All webhook writes execute inside one PL/pgSQL function invocation; PostgreSQL commits or rolls back everything together.
- **Server authoritative validation in DB:** The function recomputes expectations from the locked order row (`amount_paise`, `currency`, `status`) rather than trusting client JSON or a stale read.
- **Serialization:** `SELECT ... FOR UPDATE` on `payment_orders` guarantees concurrent webhook transactions for the same order run serially.
- **Idempotency & conflicts:** Existing event/payment rows are compared on order, expected status, and amount; exact matches return `already_processed`, mismatches return `conflict` before any write. In C1 this lookup runs immediately after the order lock and before amount/currency checks.
- **Second-capture reconciliation (P1-T01-C1):** A distinct captured payment against an already-`paid` order is recorded in the existing ledger as a `captured` row flagged with `raw_event_summary.reconciliationRequired = true` and returns outcome `reconciliation_required`; the order stays `paid`, enrollment/progress are untouched, and no automatic refund occurs (see C1 report §5–§6).
- **Minimal application surface:** Repository exposes one `processWebhookEvent(params)` method that calls `admin.rpc("process_razorpay_payment_webhook", ...)`; service validates payload, calls once, maps outcome to existing error contracts, audits on newly settled capture and on reconciliation-required captures.
- **Defense in depth:** Trigger `trg_payment_orders_status_transition` blocks invalid transitions at the database layer for any writer.

---

## 8. Database Migration (Forward-Only)

**File:** `supabase/migrations/20261226000001_bug017_atomic_payment_settlement.sql` (new; historical migrations untouched).

Contents:

1. `public.enforce_payment_order_status_transition()` trigger function (`SET search_path = ''`) and trigger `trg_payment_orders_status_transition` (`BEFORE UPDATE OF status ON public.payment_orders FOR EACH ROW`). Same-status updates pass through; allowed changes:
   - `created -> paid | failed | expired`
   - `failed -> paid`
   - `expired -> paid`
   - `paid -> refunded`
   - `refunded` is terminal; invalid transitions raise `check_violation` (`Invalid payment order status transition: <old> -> <new>`).
2. `public.process_razorpay_payment_webhook(p_event_type text, p_gateway_order_id text, p_gateway_payment_id text, p_webhook_event_id text, p_amount_paise integer, p_currency text, p_raw_event_summary jsonb)` returning `jsonb` (`SECURITY DEFINER`, `SET search_path = ''`, all objects schema-qualified as `public.*` / `pg_catalog.*`).
3. Permissions: `REVOKE ALL` on both functions from `PUBLIC`; conditional `REVOKE` from `anon` and `authenticated`; conditional `GRANT EXECUTE` to `service_role` inside a `DO` block guarded by `pg_roles` checks so the migration also applies to plain PostgreSQL test databases where Supabase roles are stubbed.
4. Idempotent DDL (`CREATE OR REPLACE FUNCTION`, `DROP TRIGGER IF EXISTS` + `CREATE TRIGGER`), so re-application is safe. No table/column destructive changes and no data backfill.

**Corrective migration (P1-T01-C1):** `supabase/migrations/20261226000002_bug017_c1_reconciliation_hardening.sql` replaces `public.process_razorpay_payment_webhook(...)` (same signature, `SECURITY DEFINER`, `SET search_path = ''`, `service_role`-only grants re-asserted) with the reconciliation behavior in §9–§10. It creates no tables, columns, statuses, or data backfill and is idempotent; both migrations must be applied in order.

---

## 9. Atomic Settlement RPC — Behavior Specification

Inputs are the verified webhook event fields. The function returns a JSON outcome object consumed by the repository mapper.

1. **Payload validation:** Event must be `payment.captured` or `payment.failed`; order id, webhook event id, and (for captured) payment id must be non-blank; amount must be non-null `> 0`; currency non-blank. Otherwise `invalid_payload` (no writes).
2. **Order lock:** `SELECT ... FROM public.payment_orders WHERE gateway_order_id = p_gateway_order_id FOR UPDATE`. Unknown order → `order_not_found` (no writes).
3. **Idempotency/conflict lookup (before new writes):** Finds a `payment_transactions` row matching `webhook_event_id` or (if non-null) `gateway_payment_id`. If found and it belongs to the same order, has the expected status (`captured` for captured, `failed` for failed), and same amount → `already_processed` with existing transaction/order/enrollment identifiers, `already_processed: true`. Otherwise → `conflict` (no writes).
4. **`payment.captured` path:**
   - If order `refunded` → `invalid_state` (409 at service, no writes).
   - If order already `paid` (no matching duplicate ledger row) → **C1 reconciliation branch:** locate the earliest captured transaction on the order (returned as `existing_transaction_id` in the RPC result and `existingCapturedTransactionId` in the stored summary), insert a new `payment_transactions` row (`status = 'captured'`, `signature_verified = true`, sanitized summary plus `currency`, `amountPaise`, `reconciliationRequired: true`, `reconciliationReason`, `existingCapturedTransactionId`, `amountMatchesOrder`, `currencyMatchesOrder`; `unique_violation` → `conflict`), and return `reconciliation_required` with `reason`, transaction ids, order/student/course ids, enrollment id/status, amount/currency match flags, `already_processed: false`. Reason is `distinct_capture_on_paid_order` when a prior captured row exists, otherwise `capture_on_paid_order_without_existing_capture`. Order remains `paid`; enrollment is untouched.
   - Otherwise (order `created`, `failed`, or `expired`): check `p_currency IS DISTINCT FROM v_order.currency` → `currency_mismatch`; check `p_amount_paise IS DISTINCT FROM v_order.amount_paise` → `amount_mismatch` (no writes on either).
   - Insert `payment_transactions` (`status = 'captured'`, `signature_verified = true`, sanitized summary with `currency`/`amountPaise`; `unique_violation` mapped to `conflict`), update order to `paid`, insert enrollment `active` only if none exists (existing rows/progress preserved); return `settled` with order/student/course/transaction/enrollment identifiers.
5. **`payment.failed` path:**
   - Check currency and amount against the order (mismatches → `currency_mismatch` / `amount_mismatch`, no writes).
   - Insert `payment_transactions` (`status = 'failed'`, `signature_verified = true`, summary including `currency`/`amountPaise`; `unique_violation` mapped to `conflict`).
   - Only when order is `created`, update order to `failed` (`WHERE id = ... AND status = 'created'`); otherwise leave order status unchanged (`paid`, `expired`, `refunded`, or existing `failed`).
   - Return `failed_recorded` with the resulting order status.
6. **Rollback guarantee:** Any raised error (forced or real) aborts the function statement; PostgreSQL rolls back the transaction row insert, order update, and enrollment insert together (and the reconciliation ledger row on the reconciliation branch).

---

## 10. Idempotency, Duplicate & Conflict Rules

| Scenario | RPC outcome | Service result / error | Writes | Audit |
| :--- | :--- | :--- | :--- | :--- |
| First valid `payment.captured` | `settled` | `200 { processed: true, alreadyProcessed: false }` | Ledger + order `paid` + enrollment | Yes (once) |
| Replay of same event id | `already_processed` | `200 { processed: true, alreadyProcessed: true }` | None | No |
| Same payment id, new event id (same order/status/amount) | `already_processed` | `200 { processed: true, alreadyProcessed: true }` | None | No |
| Distinct captured payment on already `paid` order (new payment id/event, prior capture exists) | `reconciliation_required` (reason `distinct_capture_on_paid_order`) | `200 { processed: true, alreadyProcessed: false }` | New `captured` ledger row flagged `reconciliationRequired`; order/enrollment unchanged | Yes once (`payment.captured.reconciliation_required`) + server warning |
| Distinct captured payment on already `paid` order with no prior captured ledger row | `reconciliation_required` (reason `capture_on_paid_order_without_existing_capture`) | `200 { processed: true, alreadyProcessed: false }` | New `captured` ledger row flagged `reconciliationRequired`; `existing_transaction_id: null`; order/enrollment unchanged | Yes once (`payment.captured.reconciliation_required`) + server warning |
| Replay of a reconciliation-required capture (same event or payment id) | `already_processed` | `200 { processed: true, alreadyProcessed: true }` | None (deduplicated) | No |
| Same payment id reused for a different order, or status mismatch | `conflict` | `409 CONFLICT` | None | No |
| Unknown `gateway_order_id` | `order_not_found` | `404 NOT_FOUND` | None | No |
| Amount/currency mismatch on non-paid capture or failed path (low or high / any different currency) | `amount_mismatch` / `currency_mismatch` | `422 UNPROCESSABLE_ENTITY` | None | No |
| Captured event on `refunded` order | `invalid_state` | `409 CONFLICT` | None | No |

Event fingerprint remains deterministic: `webhookEventId = sha256(eventType + ":" + gatewayPaymentId + ":" + rawBody)`.

**C1 note:** Rows reflecting `reconciliation_required` were introduced by migration `20261226000002` (P1-T01-C1). The original P1-T01 behavior for a distinct capture on a `paid` order (`already_processed`, no ledger row) was intentionally superseded so a second gateway capture cannot silently disappear; see the C1 report and TC-028..TC-030.

---

## 11. Concurrency Control & Locking

- The order row is locked `FOR UPDATE` before idempotency checks and all writes, so concurrent deliveries for the same order serialize. For concurrent identical (duplicate) deliveries, the first transaction settles and the waiter observes the committed ledger row/paid status and returns `already_processed`. For concurrent distinct captures (C1), the waiter observes the paid order and durably records a reconciliation-required `captured` ledger row (outcome `reconciliation_required`) without touching the order or enrollment.
- Existing enrollment lookup also uses `FOR UPDATE`. If a concurrent settlement of another order for the same student/course inserts an enrollment first, the enrollment insert catches `unique_violation` inside a subtransaction and re-selects the existing row with `INTO STRICT` rather than overwriting it.
- Verified by real two-session PostgreSQL tests: `TC-005` (concurrent duplicate delivery; session A holds the order lock with `pg_sleep`, session B blocks and returns `already_processed` after A commits; one transaction row and one enrollment) and `TC-030` (concurrent distinct captures; A settles, B waits then returns `reconciliation_required` with `existing_transaction_id` = A's row; two captured ledger rows, one enrollment).

---

## 12. Payment Order State Transition Guard

- Enforced by trigger `trg_payment_orders_status_transition` on every `UPDATE OF status`, regardless of caller role.
- Prevents `paid -> failed` (late failure event race), invalid codes (e.g. `pending`), and any downgrade from `refunded`.
- Application `payment.failed` handling no longer relies on a stale status read: it inserts the failed ledger row and conditionally updates `created -> failed` only.
- Existing status vocabulary is unchanged: orders `created, paid, failed, expired, refunded`; transactions `captured, failed, refunded`. No new states or refund workflows added.

---

## 13. Enrollment Activation & Progress Preservation

- For `payment.captured`, the function checks `public.enrollments` for `(student_id, course_id)`.
- If absent, it inserts `status = 'active'`, `progress_percent = 0`.
- If present, it leaves the row untouched: `active` remains active, `completed` remains completed, `progress_percent`/`completed_at` are preserved, and `lesson_progress` rows are not modified.
- The C1 reconciliation branch (distinct capture on an already-paid order) performs no enrollment lookup or write, so existing enrollment state and learning progress cannot change; verified by `TC-034` (completed enrollment with `completed_at` and completed `lesson_progress` preserved through both settlement and reconciliation).
- Verified by DB tests `TC-017/TC-023` (active enrollment at 60% with completed lesson preserved) and `TC-018` (completed enrollment at 100% with `completed_at` untouched).

---

## 14. Security & Least-Privilege Model

- Function is `SECURITY DEFINER` owned by migration executor, with `SET search_path = ''` and explicit `public.` / `pg_catalog.` qualifiers to prevent search-path hijacking.
- `EXECUTE` revoked from `PUBLIC`, `anon`, and `authenticated`; granted only to `service_role`, consumed through the server-only admin Supabase client (`getSupabaseAdminClient()`). C1 migration `20261226000002` replaces the function with the same signature/security attributes and re-asserts the same grants.
- Trigger function also revoked from `PUBLIC`.
- HMAC-SHA256 verification with `timingSafeEqual` remains the first step in the service, before JSON parsing or any repository/DB call.
- Sanitized `raw_event_summary` stores only event type, gateway order/payment IDs, payment method, `currency`, `amountPaise`, and (for reconciliation rows) `reconciliationRequired`, `reconciliationReason`, `existingCapturedTransactionId`, `amountMatchesOrder`, `currencyMatchesOrder` — no secrets, signatures, or raw PII.
- DB test `TC-021` verifies `has_function_privilege` is false for `anon`/`authenticated`, true for `service_role`, and that direct `SET ROLE anon/authenticated` calls fail with `permission denied` (executed after both remediation migrations).
- Read-only historical audit script `tests/db/bug017-reconciliation-audit.sql` performs no writes/DDL and returns only internal UUIDs and payment metadata (no names, emails, or phone numbers); verified under `SET default_transaction_read_only = on` by `TC-035`.

---

## 15. Backend Integration (Repository, Service, Types)

- **`src/modules/payments/types/payments.types.ts`:** Added `PaymentWebhookEventType`, `PaymentWebhookOutcome`, `ProcessPaymentWebhookParams`, `PaymentWebhookProcessingResult`, `PaymentWebhookResult`. C1 added `reconciliation_required` to `PaymentWebhookOutcome` and `existingTransactionId`/`reconciliationReason` to the processing result. Existing order/transaction DTOs retained.
- **`src/modules/payments/repositories/payments.repository.ts`:**
  - Added `processWebhookEvent(params)` calling `admin.rpc("process_razorpay_payment_webhook", {p_event_type, p_gateway_order_id, p_gateway_payment_id, p_webhook_event_id, p_amount_paise, p_currency, p_raw_event_summary})`.
  - Maps RPC rows with validation of allowed outcomes (including C1 `reconciliation_required`), mapping `existing_transaction_id` → `existingTransactionId` and `reason` → `reconciliationReason`; RPC errors throw an Error (no success ack) carrying `cause`; malformed RPC data throws.
  - Removed obsolete split-write methods: `getOrderByGatewayOrderId`, `updateOrderStatus`, `findTransactionByEventOrPaymentId`, `recordTransaction`, `activateEnrollmentFromPayment` (and unused transaction mapper/imports). Query/order-creation methods retained.
- **`src/modules/payments/services/payments.service.ts`:** `handleRazorpayWebhook` verifies signature, parses JSON, ignores unsupported events (no DB call), returns `processed: false` when a supported event lacks `order_id` (existing behavior), requires a payment id, requires an integer amount in `1..2147483647`, requires non-blank currency (normalized uppercase), calls `repo.processWebhookEvent` exactly once, maps outcome to `ApiError` / response, and audits on `settled` (plus C1 reconciliation handling below). C1 handles `reconciliation_required` by emitting `console.warn("[PAYMENT_RECONCILIATION_REQUIRED]", {...})`, writing one `payment.captured.reconciliation_required` audit log, and returning `{ processed: true, alreadyProcessed: false, eventType }` without a settled audit or any refund action.
- **`src/tests/security/rbac-and-isolation.test.ts`:** Security invariant test updated to mock `processWebhookEvent` instead of removed repository methods; still asserts tampered HMAC → 401 before repo, replay returns `alreadyProcessed`, and audit happens once.

---

## 16. API Contract & Error Mapping

Webhook success response shape is unchanged: `{ processed, alreadyProcessed, eventType }`.

| Outcome | HTTP status / code |
| :--- | :--- |
| `settled` | 200 `{ processed: true, alreadyProcessed: false, eventType }` |
| `failed_recorded` | 200 `{ processed: true, alreadyProcessed: false, eventType }` |
| `reconciliation_required` (C1) | 200 `{ processed: true, alreadyProcessed: false, eventType }` (durable flagged ledger row; warning + `payment.captured.reconciliation_required` audit; no auto-refund) |
| `already_processed` | 200 `{ processed: true, alreadyProcessed: true, eventType }` |
| `order_not_found` | 404 `NOT_FOUND` |
| `amount_mismatch` | 422 `UNPROCESSABLE_ENTITY` (handled for both captured and failed events; exact equality required) |
| `currency_mismatch` | 422 `UNPROCESSABLE_ENTITY` |
| `invalid_state` | 409 `CONFLICT` |
| `conflict` | 409 `CONFLICT` |
| `invalid_payload` | 400 `VALIDATION_ERROR` |
| Invalid signature | 401 `UNAUTHORIZED` |
| Malformed JSON / missing payment id / bad amount or currency | 400 `VALIDATION_ERROR` |
| RPC/database error | Propagated as error → route 500 (retryable; transaction rolled back) |

---

## 17. Audit Logging Behavior

- `payment.captured.settled` is written only when RPC outcome is `settled` (first successful settlement), with `actorId = studentId`, `actorRole = system_webhook`, `targetType = payment_order`, `targetId = orderId`, and metadata `{ courseId, amountPaise, gatewayPaymentId, enrollmentId }`.
- C1: `payment.captured.reconciliation_required` is written once when the RPC outcome is `reconciliation_required`, with `actorId = studentId`, `actorRole = system_webhook`, `targetType = payment_order`, `targetId = orderId`, and metadata `{ courseId, amountPaise, currency, gatewayPaymentId, transactionId, existingTransactionId, reason }`. A structured `[PAYMENT_RECONCILIATION_REQUIRED]` server warning is also emitted. No `payment.captured.settled` audit is written for that capture.
- No audit for duplicates/replays, conflicts, mismatches, failed-payment recordings, or errors.
- `writeAuditLog` remains best-effort (logs errors without throwing), so an audit failure cannot cause a committed settlement or reconciliation ledger row to be retried or reported as failed.

---

## 18. Test Strategy & Test Files

1. **Service-level unit tests (mocked repo/gateway):** `src/modules/payments/__tests__/payments.service.test.ts` rewritten/expanded from 3 to 17 tests covering signature rejection, payload validation, single-RPC invocation, audit behavior, idempotency, error mapping, retry determinism, failed-event handling, order creation regression, and C1 reconciliation-required handling (warning + single audit on first capture, deduped replay without second audit).
2. **Database-backed integration tests (real PostgreSQL):** `src/modules/payments/__tests__/payments.settlement.db.test.ts` — 27 tests covering TC-001..TC-035, `describe.skipIf(!NEXORIUM_TEST_DATABASE_URL)`. Uses `psql` child process against a dedicated test DB, fixture inserts, forced-failure triggers, two concurrent psql sessions for locking, privilege checks, constraint assertions, audit-script execution in a read-only session, and before/after row-count checks. Safety guard refuses database names not containing `test`.
3. **Test-only bootstrap:** `tests/db/bug017-bootstrap.sql` — minimal Supabase stubs (`anon`/`authenticated`/`service_role` roles, `auth.users`, `auth.uid()`, `storage.buckets`/`objects`, `storage.foldername`) so the project migrations can run on plain PostgreSQL in a disposable test cluster. Clearly marked test-only; never for production.
4. **Regression suites:** Existing `src/modules/enrollments/__tests__/enrollments.service.test.ts` (4 tests), `src/tests/security/rbac-and-isolation.test.ts` (6 tests), and all other pre-existing test files continue to pass.
5. **Historical consistency audit script (P1-T01-C1):** `tests/db/bug017-reconciliation-audit.sql` — strictly SELECT-only diagnostic with 10 check codes; validated by TC-035 against synthetic valid/inconsistent fixtures, execution under `SET default_transaction_read_only = on`, identical normal/read-only findings, and unchanged table row counts before/after.

---

## 19. Test Case Traceability Matrix (TC-001..TC-025; extended by TC-026..TC-035 in P1-T01-C1)

| TC | Scenario | Expected | Automated coverage | Result |
| :--- | :--- | :--- | :--- | :--- |
| TC-001 | Valid `payment.captured` | Ledger `captured` row, order `paid`, enrollment `active` in one operation | `payments.service.test.ts` ("TC-001/TC-002"); DB test "TC-001/TC-002" | Pass |
| TC-002 | Audit on new capture | Single `payment.captured.settled` audit with order/course/enrollment metadata | `payments.service.test.ts` ("TC-001/TC-002") | Pass |
| TC-003 | Duplicate webhook delivery (same event) | `alreadyProcessed: true`, no duplicate writes, no second audit | `payments.service.test.ts` ("TC-003"); DB test "TC-003/TC-004/TC-014" | Pass |
| TC-004 | Duplicate payment settlement (same payment id, new event) | `already_processed`, single ledger row/enrollment | `payments.service.test.ts` ("TC-004/TC-014"); DB test "TC-003/TC-004/TC-014" | Pass |
| TC-005 | Concurrent duplicate settlement calls (same payment/event id) | Second session waits on order row lock, returns `already_processed`; one ledger row/enrollment | DB test "TC-005" (concurrent distinct captures covered by TC-030) | Pass |
| TC-006 | Unknown order id | 404 `NOT_FOUND`, zero writes, no audit | `payments.service.test.ts` ("TC-006"); DB test "TC-006" | Pass |
| TC-007 | Amount mismatch (under/over payment) | 422 `UNPROCESSABLE_ENTITY`, zero writes; later exact-amount retry still settles | `payments.service.test.ts` ("TC-007"); DB test "TC-007" | Pass |
| TC-008 | Currency mismatch | 422 `UNPROCESSABLE_ENTITY`, zero writes | `payments.service.test.ts` ("TC-008"); DB test "TC-008" | Pass |
| TC-009 | Transaction insert failure | Error propagates (retryable 500 path); no writes persist | `payments.service.test.ts` (each); DB test "TC-009" | Pass |
| TC-010 | Order status update failure | Error propagates; transaction insert rolled back | `payments.service.test.ts` (each); DB test "TC-010" | Pass |
| TC-011 | Enrollment activation failure | Error propagates; transaction + order update rolled back | `payments.service.test.ts` (each); DB test "TC-011" | Pass |
| TC-012 | Post-failure state integrity | Order stays `created`; zero transactions; zero enrollments | DB tests "TC-009/010/011 ... (TC-012)" | Pass |
| TC-013 | Retry after rolled-back attempt | Same event id settles successfully exactly once | `payments.service.test.ts` ("TC-013"); DB test "TC-013" | Pass |
| TC-014 | Duplicate replay of a settled capture | `alreadyProcessed: true` (original transaction id); no new ledger row/enrollment/audit | `payments.service.test.ts` ("TC-004/TC-014"); DB test "TC-003/TC-004/TC-014" (distinct second capture is TC-028) | Pass |
| TC-015 | Late `payment.failed` after paid | Order remains `paid`; failed ledger row recorded; enrollment intact; no audit | `payments.service.test.ts` ("TC-015"); DB test "TC-015" | Pass |
| TC-016 | Failed attempt then valid captured | Order `failed -> paid`, both ledger rows exist, enrollment activated | `payments.service.test.ts` ("TC-016"); DB test "TC-016" | Pass |
| TC-017 | Existing active enrollment with progress | Existing enrollment id/status/progress preserved; no duplicate | DB test "TC-017/TC-023" | Pass |
| TC-018 | Existing completed enrollment | Remains `completed`, 100%, `completed_at` unchanged | DB test "TC-018" | Pass |
| TC-019 | Invalid HMAC signature | 401 before JSON parsing/repository call | `payments.service.test.ts` ("TC-019"); `rbac-and-isolation.test.ts` test 5 | Pass |
| TC-020 | Free-enrollment regression | Free enrollment creation/duplicate handling unchanged | Pre-existing `src/modules/enrollments/__tests__/enrollments.service.test.ts` (4 tests) | Pass |
| TC-021 | Function privileges | `anon`/`authenticated` lack EXECUTE and fail with `permission denied`; `service_role` executes successfully | DB test "TC-021" | Pass |
| TC-022 | Conflicting duplicate payment data | Payment id reused on another order → `conflict`/409, target order untouched | `payments.service.test.ts` ("TC-022"); DB test "TC-022" | Pass |
| TC-023 | Lesson progress preservation | `lesson_progress` row (`is_completed`, `completed_at`) preserved through settlement | DB test "TC-017/TC-023" | Pass |
| TC-024 | DB constraints | Duplicate payment/event ids, amount `<= 0`, invalid transaction status, invalid order status, `paid -> failed`, duplicate enrollment all rejected; state unchanged | DB test "TC-024" | Pass |
| TC-025 | Ignored/malformed/invalid payload handling | Unsupported event and missing `order_id` acked `processed: false`; malformed JSON/missing payment id/bad amount/currency → 400; structured outcomes map to 400/409/422 | `payments.service.test.ts` ("TC-025") | Pass |

**C1 supersession note:** Under P1-T01-C1, the behavior formerly asserted by TC-014 for a distinct capture on an already-paid order (return `already_processed` with no ledger row) was intentionally replaced by durable reconciliation (TC-028). TC-014 now covers duplicate replay of a settled capture, TC-005 covers concurrent duplicate deliveries, and TC-030 covers concurrent distinct captures. P1-T01-C1 also added dedicated DB coverage for `expired -> paid` (TC-026), captured-on-`refunded` rejection (`invalid_state`, TC-027), reconciliation failure rollback (TC-033), completed-enrollment/progress preservation through reconciliation (TC-034), and audit-script accuracy/read-only safety (TC-035).

### P1-T01-C1 Test Case Traceability (TC-026..TC-035; details in C1 report §8)

| TC | Scenario | Automated coverage | Result |
| :--- | :--- | :--- | :--- |
| TC-026 | Captured payment on an `expired` order | DB test "TC-026" | Pass |
| TC-027 | Captured payment on a `refunded` order rejected without writes | DB test "TC-027" | Pass |
| TC-028 | Distinct captured payment on an already-paid order recorded for reconciliation | DB test "TC-028" | Pass |
| TC-029 | Repeated delivery of the reconciliation capture deduplicated | DB test "TC-029" | Pass |
| TC-030 | Concurrent distinct captures serialize (one settles, other reconciliation-required) | DB test "TC-030" | Pass |
| TC-031 | Historical captured transaction without enrollment detected, not auto-repaired | DB test "TC-031" | Pass |
| TC-032 | Historical paid order without captured transaction detected; new capture recorded for reconciliation | DB test "TC-032" | Pass |
| TC-033 | Reconciliation record creation failure rolls back cleanly; retry records once | DB test "TC-033" | Pass |
| TC-034 | Completed enrollment and learning progress preserved through reconciliation | DB test "TC-034" | Pass |
| TC-035 | Audit script SELECT-only, accurate on valid/inconsistent fixtures, read-only | DB test "TC-035" | Pass |

---

## 20. Database-Backed Verification (Disposable PostgreSQL 16)

- **Environment:** Local PostgreSQL 16.16 Windows binaries (`initdb.exe`, `pg_ctl.exe`, `createdb.exe`, `psql.exe` from `C:\Program Files\PostgreSQL\16\bin`). Disposable cluster initialized with trust auth on `127.0.0.1:55432`, database `nexorium_bug017_test`, data directories under `C:\Users\karti\AppData\Local\Temp\opencode\` (final C1 run `nexorium-c1-pg`; original P1-T01 run `nexorium_bug017_pg`). Existing service clusters on ports 5432/5433 were not accessed or altered.
- **Schema setup (final combined run after P1-T01-C1):** Fresh database; applied `tests/db/bug017-bootstrap.sql`, then all 7 historical migrations (`20261203000001`–`20261203000007`), then `20261226000001_bug017_atomic_payment_settlement.sql`, then `20261226000002_bug017_c1_reconciliation_hardening.sql`, in order. Verified 25 public tables and both functions (`process_razorpay_payment_webhook`, `enforce_payment_order_status_transition`). Re-applied both remediation migrations in order after initial apply with exit 0 (idempotent).
- **Execution:** `NEXORIUM_TEST_DATABASE_URL=postgresql://postgres@127.0.0.1:55432/nexorium_bug017_test`, `NEXORIUM_PSQL_PATH=C:\Program Files\PostgreSQL\16\bin\psql.exe`, `npx vitest run src/modules/payments/__tests__/payments.settlement.db.test.ts`.
- **Result:** **27 passed / 27** (exit 0; ~29 s), covering TC-001..TC-035. The initial P1-T01 run before C1 was 17/17 (exit 0). Includes forced-failure rollback via temporary triggers (including reconciliation record failure), two-session lock serialization (duplicate and distinct captures), privilege checks, constraint checks, enrollment/progress preservation (including completed enrollment through reconciliation), audit-script accuracy, read-only transaction execution, and before/after row-count checks.
- **Cleanup:** Disposable cluster stopped and data directory removed after verification (existing local PostgreSQL services untouched). No staging/production connection was made.

---

## 21. Quality-Gate Verification Results & Regression Assessment

| Command | Baseline | After remediation | Notes |
| :--- | :--- | :--- | :--- |
| `npm run typecheck` | Exit 0 | **Exit 0** | No TypeScript errors. |
| `npm run lint` | Exit 0 | **Exit 0** | No ESLint errors or warnings. |
| `npm test` | 27 files / 89 tests passed | **27 passed + 1 skipped files; 103 passed + 27 skipped tests; Exit 0** | The skipped file is the DB-gated `payments.settlement.db.test.ts` (passes 27/27 when env configured — §20). |
| `npm run build` | Previously documented 60/60 routes | **Exit 0** | Next.js production build completed; 60/60 static pages generated; route table rendered without errors (no routes changed). |
| DB-backed suite (with env) | N/A | **27 passed / 27; Exit 0** | Disposable PostgreSQL 16 cluster after P1-T01-C1; initial P1-T01 run was 17/17. |

**Pre-existing failures:** none observed (baseline gates were fully green).
**New failures:** none. All 26 untouched test files continue to pass; the rewritten payments tests (17) and updated security test (still 6 tests) pass; free-enrollment tests (TC-020) pass.

---

## 22. Rollback / Recovery & Deployment Notes

- **Deployment order:** Apply migrations in strict order — `20261226000001_bug017_atomic_payment_settlement.sql`, then `20261226000002_bug017_c1_reconciliation_hardening.sql` — before deploying the updated application code. The migrations are function-replacing/additive with no schema expansion and no historical data modification. Do not re-apply `000001` alone after `000002` (that would replace the RPC with the older P1-T01 second-capture behavior).
- **Staging verification checklist:** apply both migrations to staging Supabase; run read-only `tests/db/bug017-reconciliation-audit.sql` before rollout and retain any findings for manual remediation; confirm `service_role` execute privilege and absence for `anon`/`authenticated`, plus the status trigger; send/replay Razorpay test-mode (or staging smoke) events to confirm: normal capture settles + audits once, duplicate replay is idempotent, distinct second capture records a reconciliation-required row + warning/audit with order/enrollment unchanged, and no automatic refund occurs.
- **Rollback of application:** redeploy previous build. Migration objects may remain; C1 application code requires the `000002` RPC behavior.
- **Rollback of database objects (only after application rollback; no data loss):** to restore P1-T01 RPC behavior while keeping P1-T01 migration objects, re-apply `20261226000001_bug017_atomic_payment_settlement.sql` after redeploying P1-T01 application code (reconciliation-flagged ledger rows remain as historical data). To remove all BUG-017 database objects after application rollback:
  ```sql
  DROP TRIGGER IF EXISTS trg_payment_orders_status_transition ON public.payment_orders;
  DROP FUNCTION IF EXISTS public.enforce_payment_order_status_transition();
  DROP FUNCTION IF EXISTS public.process_razorpay_payment_webhook(
    text, text, text, text, integer, text, jsonb
  );
  ```
  This restores the prior DB surface; existing `payment_transactions`/`payment_orders`/`enrollments` data is not deleted. Emergency forward-fix is preferred to dropping the trigger/function while new code remains deployed (the new code requires the RPC to exist).
- **No production migration was applied in this task.**

---

## 23. Residual Risks, Out-of-Scope, File Manifest & Sign-off

### Residual risks / follow-ups
- **Historical data:** Orders that became partially settled under the old code (ledger row present but order not `paid` / enrollment missing, or paid order with no captured ledger row) are not automatically repaired. `tests/db/bug017-reconciliation-audit.sql` (read-only) detects them; any correction requires separately approved manual remediation. Replaying a historical partial event still returns `already_processed` without auto-completing missing settlement/enrollment.
- **Dual capture edge case (handled by P1-T01-C1):** A second `payment.captured` with a different payment id/event for an already-paid order is durably recorded as a reconciliation-required `captured` ledger row and returns `reconciliation_required`; order and enrollment are unchanged, no automatic refund exists, and replays deduplicate. Manual reconciliation (e.g. approved refund) remains an operational process; there is no dedicated UI queue/ticketing integration, so teams must monitor ledger flags (`raw_event_summary ->> 'reconciliationRequired'`), `payment.captured.reconciliation_required` audit logs, server warnings, and the audit script.
- **Refund workflows:** `refunded` order status and `paid -> refunded` transition remain supported at the data layer, but refund webhook processing is not implemented (unchanged scope; capture on a refunded order returns `invalid_state`).
- **Audit script scope/performance:** full-table scans on large tables; run on a read replica or maintenance window. Ownership checks are constrained by schema (no direct `enrollments.payment_order_id`), using expected `(student_id, course_id)` matching, lesson-progress course ownership, and summary reference consistency.
- **CI integration:** DB-backed suite is skipped unless `NEXORIUM_TEST_DATABASE_URL` is provided; no CI configuration exists in the repository. CI integration is tracked as open follow-up `P1-T01-CI` in `docs/remediation/ISSUE_TRACKER.md` (not implemented in this task).
- **Staging/production rollout:** both migrations (`000001`, then `000002`), the read-only staging audit, and staging smoke tests remain pending; PM review required before commit/merge. Production migrations are not applied.

### Explicitly out of scope
- BUG-001, BUG-016, frontend/UI changes, unrelated refactors, dependency changes, real Razorpay API/credential usage, production DB changes, commit/push/deploy.
- Unrelated stale sections of `docs/database-schema.md` outside the payments tables were left untouched.

### File manifest

**Created (cumulative P1-T01 + P1-T01-C1; all uncommitted)**
- `supabase/migrations/20261226000001_bug017_atomic_payment_settlement.sql`
- `supabase/migrations/20261226000002_bug017_c1_reconciliation_hardening.sql`
- `src/modules/payments/__tests__/payments.settlement.db.test.ts`
- `tests/db/bug017-bootstrap.sql`
- `tests/db/bug017-reconciliation-audit.sql`
- `docs/remediation/phase-1/P1-T01-payment-settlement.md`
- `docs/remediation/phase-1/P1-T01-C1-final-hardening.md`
- `docs/remediation/ISSUE_TRACKER.md`

**Modified**
- `src/modules/payments/types/payments.types.ts`
- `src/modules/payments/repositories/payments.repository.ts`
- `src/modules/payments/services/payments.service.ts`
- `src/modules/payments/__tests__/payments.service.test.ts`
- `src/tests/security/rbac-and-isolation.test.ts`
- `docs/database-schema.md`
- `docs/api-documentation.md`
- `docs/security.md`
- `docs/development-progress.md`
- `README.md`

### Sign-off status
- Engineering (AI-assisted): P1-T01 + P1-T01-C1 implementation, local unit + DB-backed verification (27/27), audit-script validation, and documentation complete; no commit/push/deploy performed.
- PM review: **pending**.
- Staging verification: **pending** (both migrations + read-only audit script + smoke tests).
- Production migration: **pending** (manual approval + pre-migration backup required).
