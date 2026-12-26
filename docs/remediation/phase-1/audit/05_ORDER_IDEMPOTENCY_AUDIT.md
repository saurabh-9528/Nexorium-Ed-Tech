# 05 — BUG-007 Order Idempotency & Concurrency Regression Audit

- **Status:** **PASS (Local)**
- **Evidence:** `payments.order-coordination.db.test.ts` (**9/9**), `payments.order-coordination.e2e-db.test.ts` (**4/4**), `payments.order-coordination.service.test.ts` (**6/6**), `bug007-order-migration-preflight.sql` (clean + dirty fixture verified).

## Scenario Classification Matrix

| Scenario | Classification | Evidence |
| :--- | :--- | :--- |
| Simultaneous requests, same key | VERIFIED BY EXECUTION | `payments.order-coordination.db.test.ts` TC-003 (5 sessions) |
| Simultaneous requests, different keys (2/5/10/25) | VERIFIED BY EXECUTION | DB matrix (1 reserved, 0 duplicates) + service matrix (1 `createOrder`, 1 local active order) |
| Different students same course / same student different courses | VERIFIED BY EXECUTION | `payments.order-coordination.db.test.ts` TC-011/012 |
| Existing eligible order reuse | VERIFIED BY EXECUTION | TC-001/002/006 |
| Definite gateway failure (4xx) | VERIFIED BY EXECUTION | Service test TC-013 + DB test TC-013 |
| Gateway timeout -> unknown -> concurrent recovery | VERIFIED BY EXECUTION | `payments.order-coordination.e2e-db.test.ts` (1 `createOrder`, 1 `findOrderByReceipt`) |
| Lookup temporarily unavailable | VERIFIED BY EXECUTION | `payments.order-coordination.e2e-db.test.ts` (remains `unknown`) |
| Gateway success followed by local persistence failure | VERIFIED BY EXECUTION | `payments.order-coordination.service.test.ts` TC-015 |
| Amount / currency mismatch | VERIFIED BY EXECUTION | DB TC-019/020 + service E2E-DB mismatch test |
| Stale reservation expiry & recovery claim | VERIFIED BY EXECUTION | DB TC-017/018 (5 concurrent claims, 1 wins) |
| Migration preflight (clean & duplicate fixtures) | VERIFIED BY EXECUTION | `bug007-order-migration-preflight.sql` |
| Multiple matching gateway records | VERIFIED BY SOURCE INSPECTION | `razorpay.adapter.ts` matches `item.receipt === cleanReceipt` via `.find(...)` |
| Late gateway response after reservation expiry | VERIFIED BY SOURCE INSPECTION | `finalize_payment_order_reservation` idempotent / conflict-safe; no automated timing test |
| Settlement during concurrent retry | VERIFIED BY SOURCE INSPECTION | `reserve_payment_order` checks `enrollments` and `payment_transactions` captured rows |
