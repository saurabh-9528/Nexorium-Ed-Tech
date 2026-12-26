# 08 — Database Migration Audit

Executed on a fresh disposable PostgreSQL 16 cluster (`nexorium_test`, stopped and deleted after completion):

1. `tests/db/bug017-bootstrap.sql` — applied cleanly.
2. Original 7 migrations (`20261203000001`–`20261203000007`) — applied cleanly, untouched.
3. `20261226000001_bug017_atomic_payment_settlement.sql` — applied cleanly.
4. `20261226000002_bug017_c1_reconciliation_hardening.sql` — applied cleanly.
5. `tests/db/bug007-order-migration-preflight.sql` — clean schema: `readyForMigration: true`; synthetic duplicate fixture (`BEGIN ... ROLLBACK`): `readyForMigration: false`, `duplicateActiveOpenGroups: 1`, legitimate `paid`/`failed`/`expired` preserved.
6. `20261226000003_bug007_order_coordination.sql` — applied cleanly.
7. Idempotent re-application of `20261226000001`, `20261226000002`, `20261226000003` — all succeeded with zero errors.
8. Complete DB-backed test suite (`payments.settlement.db.test.ts` + `payments.order-coordination.db.test.ts` + `payments.order-coordination.e2e-db.test.ts`) — **40/40 passed (`DB_TEST_EXIT=0`)**.

All SECURITY DEFINER RPCs enforce `SET search_path = ''` and `service_role`-only execution.
