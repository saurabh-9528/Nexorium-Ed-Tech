# Phase 04 — Idempotent AISHE Institution Import System

**Date:** 2026-12-27
**Branch:** `staging/nexorium-v1`
**HEAD Baseline:** `0136d58ec3fb8263758d23217e8c006f5bf60ab7`
**Migration Added:** `supabase/migrations/20261227000006_phase04_aishe_import_history.sql` (20th migration)
**Scope:** Importer implementation, private import history schema, read-only validation of the real Phase 02B dataset, and isolated synthetic PostgreSQL `16.16` testing & benchmarking. **Zero real AISHE records imported into any database.** Zero Supabase Cloud access.

---

## 1. Architecture Implemented

Zero new npm dependencies. Modular TypeScript CLI under `scripts/aishe/` executed via existing `vite-node --config vitest.config.mts`:
- `types.ts` — domain types, eligibility & plan action enums
- `config.ts` — local-only DB URL guard (`postgresql://postgres@127.0.0.1:<port>/*test*`), CLI arg parser, secret redaction
- `parser.ts` — RFC-4180 CSV parser, SHA-256 verification, `dataset_manifest.json` verification, PG array parser, review code loader
- `validator.ts` — AISHE regex/prefix check, category validation, duplicate detection, explicit classification (`eligible`, `requires_review`, `quarantined`, `duplicate_conflict`), review overlap reconciliation
- `planner.ts` — computes `insert_candidate`, `update_candidate`, `unchanged`, `protected_existing_record`, `duplicate_conflict` (never erases non-null with `null`; rejects older datasets & category conflicts)
- `db.ts` — safe `psql` subprocess executor + SQL literal escaping + `pg_advisory_xact_lock`
- `importer.ts` — single-transaction atomic import (`is_partner=false`, `is_active=false`, `is_manually_curated=false`, `allowed_email_domains='{}'`), records `institution_import.import_runs`, `import_changes`, `import_conflicts`
- `rollback.ts` — run-specific rollback with dry-run default; refuses protected (`is_partner`/`is_manually_curated`) and referenced (`student_profiles`/`user_roles`) records
- `cli.ts` — commands: `validate`, `dry-run`, `import`, `verify`, `history`, `rollback`

---

## 2. Real Dataset Read-Only Validation (`npm run aishe:validate`)

- Input: `C:\Users\karti\Nexorium-QA\datasets\aishe\processed\institutions_validated.csv`
- SHA-256: `E39FB14A7BC66BA05D3A3148FDD6ADD0B49482048145018CE50E536B32CE341B` (**`manifestMatched: true`**)
- `sourceExportDate`: `2026-12-27`
- `totalRows`: **`73,235`** (`college`: `54,620`, `standalone`: `17,172`, `university`: `1,443`)
- **`eligibleCount`**: **`72,868`**
- **`requiresReviewCount`**: **`367`** (all 367 overlap with validated; 0 with quarantined)
- `quarantinedCount`: `0` (2 missing-district rows remain in `invalid_records.csv`)
- `duplicateConflictCount`: `0`, `errors`: `[]`

---

## 3. Disposable PostgreSQL 16.16 Synthetic Integration & Security Results

| Check | Result |
|---|---|
| Fresh `20/20` migrations on 4 DBs | **PASS** |
| `anon` `SELECT institution_import.import_runs` | **DENIED** (`True`) |
| `authenticated` `SELECT institution_import.import_runs` | **DENIED** (`True`) |
| Dry-run persistent mutations | **0** (`DRY_RUN_OK`) |
| Initial import (9 new + 1 protected partner + 1 standalone) | **PASS** (`inserted=9 protected=1 ms=509`; new rows have `is_partner=false, is_active=false, is_manually_curated=false`) |
| Second identical import (idempotency) | **PASS** (`unchanged=9 protected=1 ms=500`) |
| Incremental update + UUID preservation + null overwrite prevention | **PASS** (`INCREMENTAL_UPDATE_AND_NULL_KEEP_OK`) |
| Safe run-specific rollback | **PASS** (`ROLLBACK_OK`) |
| Rollback refusal on manually curated row | **PASS** (`ROLLBACK_PROTECT_OK reverted=8 refused=1`) |
| Existing DB tests on 20-migration schema | **74/74 PASS** (Group A: 49/49, Group B: 20/20, Group C: 5/5) |

---

## 4. Measured Benchmarks (Synthetic, Disposable PG 16.16)

| Batch Size | Inserted | Duration (ms) | RSS (MB) | RSS Delta (MB) |
|---:|---:|---:|---:|---:|
| 100 | 100 | 599 | 97.5 | +0.6 |
| 1,000 | 1,000 | 1,830 | 103.8 | +5.4 |
| 10,000 | 10,000 | 12,111 | 154.9 | +51.0 |

*(Extrapolated linear estimate for 72,868 eligible rows: ~88s — actual full local rehearsal belongs to Phase 05.)*

---

## 5. Regression Results

- `npm run typecheck` (pre- & post-build): **Exit 0**
- `npm run lint`: **Exit 0**
- `npm test`: **66 passed | 10 skipped (76 files), 408 passed | 74 skipped (482 tests)** (`+5` new Phase 04 unit tests)
- `npm run build`: **Exit 0**, **62/62 static pages**, `ƒ Proxy (Middleware)`, 0 warnings
- `npm run test:e2e -- --workers=2`: **57/57 PASSED** (`1.1m`, HLS fixtures reused in `419ms`)

## 6. Phase 05 Readiness Verdict

**`READY FOR PHASE 05 (FULL LOCAL AISHE DATASET REHEARSAL)`**
