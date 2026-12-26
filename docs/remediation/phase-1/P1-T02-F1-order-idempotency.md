# P1-T02-F1 — BUG-007: Payment Order Creation Concurrency, Idempotency & Interrupted-Request Recovery

| Field | Value |
| :--- | :--- |
| Bug ID | BUG-007 |
| Task ID | P1-T02-F1 |
| Priority | High |
| Phase | Remediation Phase 1 — Critical Bug Resolution |
| Status | **Implemented and Locally Verified; Pending Staging Verification / PM Review** |
| Date | 2026-12-26 |
| Branch / Base commit | `feat/nexorium-platform-v1` @ `5623f4087a1ccd3fb2e5148e24cb954eb1c387a2` (all work uncommitted) |
| Migration | `supabase/migrations/20261226000003_bug007_order_coordination.sql` (forward-only; not applied to staging/production) |
| Tracker | [ISSUE_TRACKER.md](../ISSUE_TRACKER.md) |
| Related reports | [P1-T01-payment-settlement.md](P1-T01-payment-settlement.md), [P1-T01-C1-final-hardening.md](P1-T01-C1-final-hardening.md), [P1-T02-razorpay-checkout.md](P1-T02-razorpay-checkout.md) |

---

## 1. Executive Summary

P1-T02 added client-side single-flight clicking and `idempotencyKey` reuse, plus open-order lookup on the server. However, under concurrent requests from separate browser tabs, devices, or application instances — especially with **different** idempotency keys — the database lacked an active-order uniqueness guarantee, reservation lease, or interrupted-request recovery mechanism.

P1-T02-F1 resolves BUG-007 at the database and service layers **without** holding database transactions open during external HTTP calls and **without** altering historical migrations, P1-T01 atomic webhook settlement, or P1-T01-C1 reconciliation:

- **Forward migration (`20261226000003_bug007_order_coordination.sql`):**
  - Adds minimal non-sensitive coordination columns to `public.payment_orders`: `receipt`, `gateway_status` (`reserving` | `ready` | `unknown` | `failed_definite`), `reservation_expires_at`, and `last_error_code`.
  - Adds partial unique index `uq_payment_orders_active_student_course` on `(student_id, course_id) WHERE status = 'created'`.
  - Adds partial unique index `uq_payment_orders_receipt` on `(receipt) WHERE receipt IS NOT NULL`.
  - Adds four `SECURITY DEFINER`, `SET search_path = ''`, `service_role`-only RPCs:
    - `public.reserve_payment_order(...)`
    - `public.finalize_payment_order_reservation(...)`
    - `public.fail_payment_order_reservation(...)`
    - `public.claim_payment_order_recovery(...)`
- **Service & gateway coordination:**
  - `RazorpayPaymentGateway.createOrder` now uses `AbortSignal.timeout(10_000)` and throws typed `GatewayOrderError` distinguishing **definite** 4xx rejections from **unknown** outcomes (timeouts, network drops, 408/429/5xx).
  - `RazorpayPaymentGateway.findOrderByReceipt` uses Razorpay's documented `GET /v1/orders?receipt=...&count=5` endpoint strictly to recover interrupted or timed-out reservations without blindly creating duplicate upstream orders.
  - `createCoursePaymentOrder` follows reserve → (release DB lock) → external HTTP call → finalize / fail / mark-unknown.

All quality gates, **165 regular automated tests**, **36 real PostgreSQL 16 DB-backed tests** (27 P1-T01/C1 settlement + 9 BUG-007 coordination & concurrency matrix), **62/62 static build pages**, and **10/10 Playwright E2E tests** pass locally.

---

## 2. Confirmed Root Cause

1. No PostgreSQL uniqueness constraint prevented two concurrent requests with different `idempotency_key` values from creating two open `status = 'created'` rows for the same `(student_id, course_id)`.
2. No reservation lease existed before calling Razorpay, so concurrent tabs/devices/instances could each invoke `POST /v1/orders`.
3. Network timeouts, dropped responses, process crashes, or local persistence failures after gateway order creation left no correlation record (`receipt` / `gateway_status = 'unknown'`) to safely recover via provider lookup before retrying.
4. No automatic expiry/replacement existed for unpaid `created` orders whose course price or currency changed before payment.

---

## 3. Official Razorpay Orders API References

Consulted official Razorpay documentation (`razorpay.com`):
- **Create Order:** `POST https://api.razorpay.com/v1/orders` with `receipt` (unique correlation ID, max 40 chars).
- **Fetch All Orders:** `GET https://api.razorpay.com/v1/orders` supports optional `receipt`, `from`, `to`, `count`, `skip` query parameters.
- **Provider limitation:** Razorpay does **not** document an arbitrary `Idempotency-Key` HTTP header for `POST /v1/orders` guaranteeing exactly-once creation across lost responses. Therefore, nexorium persists a deterministic 35-character `receipt` (`nx_<uuid_no_hyphens>`) locally before calling Razorpay and recovers uncertain outcomes via `GET /v1/orders?receipt=...` before permitting new order creation.

---

## 4. Architecture Decisions

- **Two-phase database coordination (no DB lock across HTTP):**
  1. `reserve_payment_order` acquires a transaction-scoped advisory lock (`pg_advisory_xact_lock`) keyed on `(student_id, course_id)` and atomically checks enrollment, `idempotency_key`, active open orders, price/currency drift, and stale leases. It commits immediately and **releases the lock before any HTTP call**.
  2. External `POST /v1/orders` runs with zero DB transaction held open.
  3. `finalize_payment_order_reservation` verifies exact amount/currency and transitions `reserving -> ready` with `gateway_order_id`.
- **Unrelated purchases remain parallel:** Advisory lock is hashed on `student_id || ':' || course_id`, so different students purchasing the same course or the same student purchasing different courses never serialize against each other.
- **DB-level backstop:** Partial unique index `uq_payment_orders_active_student_course` guarantees at most one open `created` order per `(student_id, course_id)` even if invoked outside the RPC.
- **Interrupted-request recovery:** Unknown outcomes (`gateway_timeout`, `gateway_network_error`, `408`/`429`/`5xx`, `persistence_failed`, or expired `reserving` leases) move to `gateway_status = 'unknown'`. Only one concurrent caller can win `claim_payment_order_recovery` to query `GET /v1/orders?receipt=...` and finalize the existing upstream order or confirm absence.

---

## 5. Files Created and Modified

### Created in P1-T02-F1
- `supabase/migrations/20261226000003_bug007_order_coordination.sql`
- `src/modules/payments/__tests__/payments.order-coordination.db.test.ts` (9 real PostgreSQL tests including 2/5/10/25 concurrency matrix)
- `src/modules/payments/__tests__/payments.order-coordination.service.test.ts` (6 unit tests)
- `docs/remediation/phase-1/P1-T02-F1-order-idempotency.md`

### Modified in P1-T02-F1
- `src/shared/lib/payments/types.ts` (`GatewayOrderError`, optional `findOrderByReceipt`)
- `src/shared/lib/payments/razorpay.adapter.ts` (`AbortSignal.timeout(10_000)`, definite vs. unknown error classification, `findOrderByReceipt`)
- `src/modules/payments/types/payments.types.ts` (coordination DTO fields and RPC result types)
- `src/modules/payments/repositories/payments.repository.ts` (`reserveOrder`, `finalizeOrderReservation`, `failOrderReservation`, `claimOrderRecovery`)
- `src/modules/payments/services/payments.service.ts` (`createCoursePaymentOrder` two-phase coordination and recovery workflow)
- `docs/remediation/ISSUE_TRACKER.md`

### Preserved Untouched
- All historical migrations (`20261203000001`–`20261203000007`)
- `20261226000001_bug017_atomic_payment_settlement.sql`
- `20261226000002_bug017_c1_reconciliation_hardening.sql`
- `payments.settlement.db.test.ts` (27/27 passed)

---

## 6. Concurrency Verification Matrix (Real PostgreSQL 16)

Executed against a fresh disposable local PostgreSQL 16 cluster (`nexorium_test`) with all 10 migrations applied in order and separate `psql` sessions firing concurrently with **distinct** idempotency keys:

| Concurrency | Reserved | `reservation_in_progress` | Other | Local `created` Orders | Failed Queries | Duplicate Eligible Orders |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 1 | 1 | 0 | 1 | 0 | 0 |
| 5 | 1 | 4 | 0 | 1 | 0 | 0 |
| 10 | 1 | 9 | 0 | 1 | 0 | 0 |
| 25 | 1 | 24 | 0 | 1 | 0 | 0 |

---

## 7. Regression & Quality Gate Results

| Check | Command | Result | Exit Code |
| :--- | :--- | :--- | :---: |
| TypeScript | `npm run typecheck` | Passed | 0 |
| ESLint | `npm run lint` | Passed (0 errors, 0 warnings) | 0 |
| Regular unit tests | `npm test` (DB env unset) | **31 passed \| 2 skipped (33 files); 165 passed \| 36 skipped (201 tests)** | 0 |
| DB-backed suite (PostgreSQL 16) | `run-db-tests.ps1` (10 migrations + idempotent re-apply) | **36/36 passed** (`27` settlement + `9` coordination/concurrency) | 0 |
| Production build | Clean `npm run build` | **62/62 static pages generated** | 0 |
| Playwright E2E | `npm run test:e2e` | **10/10 passed** (`5` public/SEO/auth + `5` paid-checkout viewports; task stopped after output completed due to Windows `npm run start` pipe handle) | 10/10 OK |

---

## 8. Remaining Risks & Follow-Ups

- **External provider semantics:** Because Razorpay Orders API does not expose an arbitrary `Idempotency-Key` header for exactly-once creation, an extreme simultaneous failure of both `POST /v1/orders` response delivery and subsequent `GET /v1/orders?receipt=...` lookup leaves the reservation in `gateway_status = 'unknown'` for safe manual reconciliation rather than risking duplicate orders.
- **Staging verification pending:** Apply migrations `20261226000001`, `20261226000002`, and `20261226000003` in order on staging, verify Razorpay test-mode `GET /v1/orders?receipt=...` recovery behavior, and monitor `[PAYMENT_ORDER_PERSISTENCE_FAILED]` warnings.
- **Existing tracked follow-ups preserved:** `P1-T01-CI` (CI integration for DB-backed suites and read-only audit script).

---

## 9. Deployment Prerequisites

1. Pre-migration backup per `docs/backup-and-recovery.md`.
2. Apply migrations strictly in filename order (`20261226000001` → `20261226000002` → `20261226000003`).
3. Verify zero pre-existing duplicate `status = 'created'` rows per `(student_id, course_id)` before applying `20261226000003` on staging/production (so `uq_payment_orders_active_student_course` builds cleanly).
4. **Rollback guidance:** The new columns and RPCs are additive; application rollback does not require dropping columns. To disable coordination temporarily without data loss, drop only the new RPCs or unique index after PM approval (never delete financial rows).
