# Phase 02 - Migration Execution Results

All **16 migrations** applied cleanly with `ON_ERROR_STOP=1` after `tests/db/bug017-bootstrap.sql` on all three disposable databases in both Round 1 and Round 2 (96 total migration executions, **96/96 exit 0**).

Only expected PostgreSQL `NOTICE` messages (`trigger ... does not exist, skipping`, `policy ... does not exist, skipping`) were emitted from idempotent `DROP ... IF EXISTS` statements. Zero errors or warnings.

## Round 1 `nexorium_ci_test` Durations

| Step | Duration (ms) | Exit Code |
|---|---:|---:|
| `createdb nexorium_ci_test` | 436 | 0 |
| `bug017-bootstrap.sql` | 122 | 0 |
| All 16 migrations combined | 3,144 | 0 |
| `createdb nexorium_worker_test` / bootstrap / 16 migrations | 548 / 135 / OK | 0 |
| `createdb nexorium_events_test` / bootstrap / 16 migrations | 449 / 137 / OK | 0 |

Per-migration timings are recorded in [03-MIGRATION-INVENTORY.csv](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/docs/qa/final/phase-02/03-MIGRATION-INVENTORY.csv).
