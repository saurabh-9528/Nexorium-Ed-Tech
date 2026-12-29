# AISHE Institution Import Runbook

## Prerequisites

- PostgreSQL 16+ with all **20 migrations** applied (including `20261227000006_phase04_aishe_import_history.sql`).
- Verified Phase 02B processed dataset (`institutions_validated.csv`, `dataset_manifest.json`, `manual_review_required.csv`) located outside the repository.
- Explicit local/disposable database URL via `NEXORIUM_TEST_DATABASE_URL` (safety guard rejects non-loopback or non-`*test*` databases in Phase 04).
- Licensing prerequisite: Confirm official reuse terms (`PENDING VERIFICATION` in Phase 02B) before publishing imported institutions publicly.

## CLI Commands

```powershell
# 1. Read-only validation (no DB required)
npm run aishe:validate -- --input <institutions_validated.csv> --manifest <dataset_manifest.json> --review-file <manual_review_required.csv>

# 2. Dry-run preview against target DB (zero mutations)
npm run aishe:dry-run -- --input <csv> --manifest <manifest> --review-file <review>

# 3. Execute idempotent import (requires explicit --execute)
npm run aishe:import -- --input <csv> --manifest <manifest> --review-file <review> --execute --batch-size 500

# 4. Verify counts & inspect recent runs
npm run aishe:verify
npm run aishe:history

# 5. Rollback a run (dry-run by default; add --execute to apply)
npm run aishe:rollback -- --run-id <uuid>
npm run aishe:rollback -- --run-id <uuid> --execute
```

## Safety Guarantees

- New rows default to `is_partner = false`, `is_active = false`, `is_manually_curated = false`, `allowed_email_domains = '{}'`.
- Existing `is_partner = true` and `is_manually_curated = true` rows are never overwritten.
- Incoming `NULL` values never erase existing non-null fields.
- Older `source_export_date` datasets and category conflicts are recorded in `institution_import.import_conflicts` and skipped.
- Rollback refuses to delete referenced institutions (`student_profiles` / `user_roles`) or modify protected rows.
