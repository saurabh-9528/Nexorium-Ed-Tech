# P1-T02-F1-C1 — BUG-007 Final Verification: Playwright Lifecycle, Service-Level Concurrency & Migration Preflight

| Field | Value |
| :--- | :--- |
| Bug ID | BUG-007 |
| Task ID | P1-T02-F1-C1 (corrective verification follow-up to P1-T02-F1) |
| Priority | High |
| Phase | Remediation Phase 1 — Critical Bug Resolution |
| Status | **Implemented and Locally Verified; Pending Staging Verification / PM Review** |
| Date | 2026-12-26 |
| Branch / Base commit | `feat/nexorium-platform-v1` @ `5623f4087a1ccd3fb2e5148e24cb954eb1c387a2` (all work uncommitted) |
| Tracker | [ISSUE_TRACKER.md](../ISSUE_TRACKER.md) |
| Parent report | [P1-T02-F1-order-idempotency.md](P1-T02-F1-order-idempotency.md) |

---

## 1. Executive Summary

P1-T02-F1-C1 closes all remaining local verification gaps from P1-T02-F1 without redesigning payment architecture or modifying historical migrations:

1. **Playwright termination root cause identified and fixed.** `DEBUG=pw:webserver` proved Playwright's built-in `webServer` hung inside `Terminating the WebServer` even on `public-and-auth-flows.spec.ts` alone — Playwright spawns with `shell: true`, explicitly skips graceful shutdown on Windows (`node_modules/playwright/lib/runner/index.js`), and hangs in its Windows process-tree killer inside this sandbox. Replacing `webServer` with explicit `globalSetup` / `globalTeardown` (`shell: false`, tracking and terminating only the single test-owned Next.js PID) produced **3 consecutive clean E2E runs with natural exit code 0**, zero leftover listening ports, and zero leftover PID files.
2. **Service-level concurrency & recovery verified against real PostgreSQL 16.** Added `payments.order-coordination.e2e-db.test.ts` exercising the actual `createCoursePaymentOrder` service + real PostgreSQL RPCs + instrumented simulated Razorpay gateway. Across 2, 5, 10, and 25 concurrent service calls, **exactly 1** simulated gateway `createOrder` call fired in every tier, with 0 duplicate active orders and 0 unexpected errors.
3. **Read-only pre-migration preflight diagnostic created and verified.** Added `tests/db/bug007-order-migration-preflight.sql` (SELECT-only, zero PII, compatible with the pre-`20261226000003` schema) and validated both clean (`readyForMigration: true`) and synthetic duplicate-open-order (`readyForMigration: false`) fixtures.

---

## 2. Playwright Termination Root Cause & Fix

- **Disproved hypothesis:** Changing `npm run start` to `node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3000` inside `webServer` still hung after the 10th `ok`.
- **Confirmed root cause (`DEBUG=pw:webserver`):** Playwright logged `Terminating the WebServer` after all tests passed and hung indefinitely inside `this._killProcess?.()`. In `node_modules/playwright/lib/runner/index.js` lines 948–956, Playwright unconditionally spawns `webServer` with `shell: true` and throws `"Graceful shutdown is not supported on Windows"`, falling back to Windows process-tree killing.
- **Minimal fix:**
  - [tests/e2e/global-setup.ts](../../../tests/e2e/global-setup.ts): Respects existing healthy servers when `!process.env.CI`; otherwise spawns Next.js directly with `shell: false`, `stdio: "ignore"`, `child.unref()`, records only its exact PID in `%TEMP%\nexorium-playwright-webserver.pid`, and polls `/api/v1/health`.
  - [tests/e2e/global-teardown.ts](../../../tests/e2e/global-teardown.ts): Terminates only that exact test-owned PID (`SIGTERM`, falling back to `SIGKILL` only if still alive after 5s) and removes the PID file.
  - [playwright.config.ts](../../../playwright.config.ts): Wires `globalSetup`/`globalTeardown` and removes `webServer`.

### 2.1 Three Consecutive Natural E2E Executions

| Run | Start | End | Duration (s) | Passed / Failed / Skipped | Exit Code | Listening `:3000` | PID File Present |
| :---: | :--- | :--- | ---: | :---: | :---: | :---: | :---: |
| 1 | `2026-12-26T13:48:54+05:30` | `2026-12-26T13:49:23+05:30` | 28.50 | 10 / 0 / 0 | **0** | 0 | `False` |
| 2 | `2026-12-26T13:49:23+05:30` | `2026-12-26T13:49:45+05:30` | 22.67 | 10 / 0 / 0 | **0** | 0 | `False` |
| 3 | `2026-12-26T13:49:46+05:30` | `2026-12-26T13:50:07+05:30` | 21.43 | 10 / 0 / 0 | **0** | 0 | `False` |

All three runs exited naturally with zero manual termination.

---

## 3. Service-Level Concurrency & Recovery Matrix (Real PostgreSQL 16)

Actual `createCoursePaymentOrder` service + real PostgreSQL RPCs + instrumented simulated Razorpay gateway:

| Concurrency | Gateway `createOrder` Calls | Gateway `findOrderByReceipt` Calls | Succeeded | Pending (`409`) | Other Errors | Local Active Orders |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | **1** | 0 | 1 | 1 | 0 | **1** |
| 5 | **1** | 0 | 1 | 4 | 0 | **1** |
| 10 | **1** | 0 | 1 | 9 | 0 | **1** |
| 25 | **1** | 0 | 6* | 19 | 0 | **1** |

\* In the 25-request burst, 1 request reserved and created the single gateway order; 5 trailing requests arrived after finalization and legitimately reused the exact same finalized `gatewayOrderId` (verified `uniqueGatewayOrderIds.size === 1`).

### 3.1 Recovery Scenarios Verified
- **Timeout → `unknown` → 5 concurrent recoveries:** `createOrder` called **1** time; `findOrderByReceipt` called **1** time; exactly 1 recovery finalized and returned the original upstream `gatewayOrderId`.
- **Lookup temporarily unavailable:** Order remains `gateway_status = 'unknown'`; zero duplicate `createOrder` calls.
- **Recovery amount mismatch:** Order remains `gateway_status = 'unknown'` with `last_error_code = 'recovery_mismatch'` for manual reconciliation; zero duplicate `createOrder` calls.

### 3.2 DB-Level Concurrency Matrix (Preserved)

| Concurrency | Reserved | `reservation_in_progress` | Other | Local `created` Orders | Failed Queries |
| ---: | ---: | ---: | ---: | ---: | ---: |
| 2 | 1 | 1 | 0 | 1 | 0 |
| 5 | 1 | 4 | 0 | 1 | 0 |
| 10 | 1 | 9 | 0 | 1 | 0 |
| 25 | 1 | 24 | 0 | 1 | 0 |

---

## 4. Migration Preflight Diagnostic (`tests/db/bug007-order-migration-preflight.sql`)

- Strictly `SELECT`-only, zero DDL/DML, zero PII, compatible with the pre-`20261226000003` schema.
- **Clean pre-`20261226000003` database (read-only session):**
  - `readyForMigration: true`, `duplicateActiveOpenGroups: 0`, `blankIdempotencyKeys: 0`, `openOrdersMissingGatewayId: 0`, `openOrdersWithCapturedTx: 0`.
- **Synthetic duplicate fixture (`BEGIN ... ROLLBACK`):**
  - Seeded 3 open `created` orders (1 with `NULL` `gateway_order_id`) plus 1 `paid`, 1 `failed`, and 1 `expired` order for the same `(student_id, course_id)`.
  - Reported `readyForMigration: false`, `duplicateActiveOpenGroups: 1` (`openOrderCount: 3`), `openOrdersMissingGatewayId: 1`, and left `paid`/`failed`/`expired` historical rows untouched as non-blockers.

### 4.1 Safe Manual Resolution Procedure for Preflight Blockers
1. Inspect every `duplicateActiveOpenOrders` group returned by the preflight script (do **not** delete rows).
2. Confirm with Razorpay whether any `gateway_order_id` in the group has an authorized/captured payment.
3. Keep at most one legitimate unpaid `created` order (preferring the most recent ready order), and transition confirmed-abandoned extra `created` rows to `'expired'` via an explicitly approved manual SQL change with backup and audit notes.
4. Re-run `bug007-order-migration-preflight.sql` until `readyForMigration: true` before applying `20261226000003`.

---

## 5. Full Regression & Quality Verification

| Check | Result | Exit Code |
| :--- | :--- | :---: |
| `npm run typecheck` | Passed | **0** |
| `npm run lint` | Passed (0 errors, 0 warnings) | **0** |
| `npm test` (DB env unset) | **31 passed \| 3 skipped (34 files); 165 passed \| 40 skipped (205 tests)** | **0** |
| DB-backed suite (PostgreSQL 16, 10 migrations + preflight + idempotent re-apply) | **40/40 passed** (`27` settlement + `9` DB coordination + `4` service-level concurrency & recovery; 39.15s) | **0** |
| Clean `npm run build` | Passed (62/62 static pages) | **0** |
| `npm run test:e2e` (3 consecutive runs) | **10/10 passed on all 3 runs, natural exit, 0 leftover ports** | **0 / 0 / 0** |

---

## 6. Files Created and Modified in P1-T02-F1-C1

### Created
- `tests/e2e/global-setup.ts`
- `tests/e2e/global-teardown.ts`
- `tests/db/bug007-order-migration-preflight.sql`
- `src/modules/payments/__tests__/payments.order-coordination.e2e-db.test.ts`
- `docs/remediation/phase-1/P1-T02-F1-C1-final-verification.md`

### Modified
- `playwright.config.ts`
- `docs/remediation/ISSUE_TRACKER.md`

---

## 7. Remaining Follow-Ups (External / Out of Scope)

- `P1-T01-CI`: CI integration for PostgreSQL-backed payment suites and read-only audit/preflight scripts.
- Hosted Razorpay **test-mode** checkout & staging webhook delivery verification.
- Actual provider recovery verification (`GET /v1/orders?receipt=...`) against Razorpay test mode.
- Staging database migration (`20261226000001` → `000002` → preflight → `000003`).
- Historical payment reconciliation run on staging before rollout.
- Production deployment approval (separate manual authorization + pre-migration backup).
