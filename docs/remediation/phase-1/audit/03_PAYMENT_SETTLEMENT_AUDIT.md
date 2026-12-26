# 03 — BUG-017 Atomic Payment Settlement Regression Audit

- **Status:** **PASS (Local)**
- **Evidence:** `payments.settlement.db.test.ts` (**27/27 passed** on fresh PostgreSQL 16 with all 10 migrations applied + idempotent re-apply) and `payments.service.test.ts` (**17/17 passed**).

## Verified Properties

| Property | Verification Status | Evidence |
| :--- | :--- | :--- |
| Single-transaction atomic settlement RPC | VERIFIED BY EXECUTION | `public.process_razorpay_payment_webhook` (`20261226000001` + `000002`); TC-009/010/011/012 rollback tests pass |
| Exact amount & currency matching | VERIFIED BY EXECUTION | TC-007 (lower/higher), TC-008 (currency mismatch) perform zero writes |
| Order row lock & concurrent duplicate serialization | VERIFIED BY EXECUTION | TC-005 (duplicate), TC-030 (distinct concurrent captures) |
| Duplicate delivery idempotency | VERIFIED BY EXECUTION | TC-003/004, TC-029 |
| Late `payment.failed` protection | VERIFIED BY EXECUTION | TC-015 + `trg_payment_orders_status_transition` |
| Completed enrollment & lesson progress preservation | VERIFIED BY EXECUTION | TC-017/018/023/034 |
| Distinct second-capture reconciliation recording | VERIFIED BY EXECUTION | TC-028/029/030/033 |
| Historical read-only consistency audit | VERIFIED BY EXECUTION | TC-035 (`tests/db/bug017-reconciliation-audit.sql` under `default_transaction_read_only = on`) |
| Least-privilege `service_role`-only grants | VERIFIED BY EXECUTION | TC-021 |
| Non-regression after BUG-007 (`000003`) & P1-T03 | VERIFIED BY EXECUTION | 27/27 pass on full 10-migration schema |
