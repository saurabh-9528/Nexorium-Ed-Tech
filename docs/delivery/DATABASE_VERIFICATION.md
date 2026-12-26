# Database Verification Report (PostgreSQL 16)

**Date:** 2026-12-27  
**Engine:** Disposable local PostgreSQL 16 (`127.0.0.1:55465`, stopped and deleted after run: `DISPOSABLE_CLEANUP_EXISTS=False`)  
**Total Migrations Applied:** **16** (all historical migrations preserved unchanged)

---

## 1. Exact Migration Execution Order

1. `20261203000001_phase1_core_rls.sql`
2. `20261203000002_phase2_auth_triggers.sql`
3. `20261203000003_phase3_colleges_students_storage.sql`
4. `20261203000004_phase4_lms_core.sql`
5. `20261203000005_phase5_payments_certificates.sql`
6. `20261203000006_phase6_projects_career.sql`
7. `20261203000007_phase7_community_notifications_analytics.sql`
8. `20261226000001_bug017_atomic_payment_settlement.sql`
9. `20261226000002_bug017_c1_reconciliation_hardening.sql`
10. *(Run read-only `tests/db/bug007-order-migration-preflight.sql` on staging before step 11)*
11. `20261226000003_bug007_order_coordination.sql`
12. `20261226000004_bug022_lesson_progress_resume.sql`
13. `20261226000005_bug032_notification_outbox.sql`
14. `20261226000006_bug032_notification_worker.sql`
15. `20261226000007_bug032_event_recipients.sql`
16. `20261227000001_batch01_notification_reconciliation.sql`
17. `20261227000002_batch03_atomic_college_approval.sql`

## 2. Batch 05 Fresh Execution Results

| Stage | Disposable DB | Env Flags | Files | Tests | Duration | Exit |
| :--- | :--- | :--- | :---: | :---: | :---: | :---: |
| Regular DB suites | `nexorium_b5_reg_test` | `--no-file-parallelism` | 8/8 | **49/49** | `73.02s` | `0` |
| Isolated notification worker | `nexorium_b5_worker_test` | `NEXORIUM_ISOLATED_OUTBOX=1` | 1/1 | **20/20** | `37.45s` | `0` |
| Business event integration | `nexorium_b5_events_test` | `NEXORIUM_EVENT_INTEGRATION=1` | 1/1 | **5/5** | `6.31s` | `0` |
| **Total Unique DB Tests** | — | — | **10/10** | **74/74** | `2m51s` | **`0`** |

## 3. Staging Rollout Notes

- Run `tests/db/bug017-reconciliation-audit.sql` (read-only `SELECT`) on staging prior to production cutover (`EXT-DB-2`).
- Run `tests/db/bug007-order-migration-preflight.sql` before applying `20261226000003`.
- No remote staging or production database was modified in Batch 05.
