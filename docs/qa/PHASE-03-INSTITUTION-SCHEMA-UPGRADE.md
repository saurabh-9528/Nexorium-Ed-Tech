# Phase 03 — Institution Database Schema Upgrade & Application Compatibility

**Date:** 2026-12-27
**Branch:** `staging/nexorium-v1`
**HEAD Baseline:** `0136d58ec3fb8263758d23217e8c006f5bf60ab7`
**Migration Added:** `supabase/migrations/20261227000003_phase03_institution_schema_upgrade.sql`
**Scope:** Forward-only additive schema upgrade + minimal application compatibility. **Zero AISHE data imported.** Zero Supabase Cloud writes.

---

## 1. Executive Summary

`public.colleges` has been upgraded from `13` columns to **`29` columns** and from `4` indexes to **`11` indexes** (`citext`, `pg_trgm`, `plpgsql`), allowing `university_name = NULL` for Standalone institutions, protecting existing pre-import records (`is_manually_curated = true`), and adding trigram GIN indexes for ~75k–200k+ institution scale.

Application compatibility updates enforce `universityName: string | null` safely across `CollegeDTO`, `colleges.repository.ts` (explicit `PUBLIC_COLLEGE_COLUMNS` projection so internal provenance metadata is never exposed), `PublicCollegesDirectory.tsx`, and `StudentOnboardingWizard.tsx`.

**All checks passed:**
- Disposable PG `16.16` upgrade (`16 → 17` migrations) & fresh (`17/17` migrations on all 3 CI DBs): **PASS**
- All **74/74** existing PostgreSQL-backed integration tests: **PASS** (Group A: 49/49, Group B: 20/20, Group C: 5/5)
- `npm run typecheck` (pre- & post-build): **Exit 0**
- `npm run lint`: **Exit 0**
- `npm test`: **64 passed | 10 skipped (74 files), 399 passed | 74 skipped (473 tests)** (+3 new compatibility tests)
- `npm run build`: **Exit 0** (62/62 static pages, `ƒ Proxy (Middleware)`, 0 warnings)
- `npm run fixtures:hls:verify`: **Valid**

---

## 2. Schema Changes (`20261227000003_phase03_institution_schema_upgrade.sql`)

- **Extension:** `CREATE EXTENSION IF NOT EXISTS pg_trgm;`
- **Affiliation compatibility:** `ALTER TABLE public.colleges ALTER COLUMN university_name DROP NOT NULL;` (no fake `"N/A"` placeholders; no strict FK on `university_aishe_code` so the 155 incomplete + 28 discrepancy rows import cleanly).
- **New columns (16):**
  - `institution_category text NOT NULL DEFAULT 'college'` (`'college' | 'university' | 'standalone'`)
  - `institution_type text`, `management_type text`
  - `university_aishe_code varchar(32)`, `university_type text`
  - `website_url text`, `establishment_year smallint`, `location_type text`, `pin_code varchar(10)`
  - `acronym_candidates text[] NOT NULL DEFAULT '{}'`, `verified_aliases text[] NOT NULL DEFAULT '{}'`
  - `source_name text`, `source_export_date date`, `source_record_identifier text`, `last_imported_at timestamptz`
  - `is_manually_curated boolean NOT NULL DEFAULT false`
- **Existing record protection:** `UPDATE public.colleges SET is_manually_curated = true WHERE source_name IS NULL AND last_imported_at IS NULL;`
- **Constraints added (no uniqueness on `name`):**
  - `chk_colleges_name_non_empty` (`btrim(name) <> ''`)
  - `chk_colleges_category` (`IN ('college', 'university', 'standalone')`)
  - `chk_colleges_establishment_year` (`NULL OR BETWEEN 1500 AND 2100`)
  - `chk_colleges_aishe_code_non_empty` (`NULL OR btrim(aishe_code) <> ''`)
- **Indexes added:**
  - `idx_colleges_category_active` (`(institution_category, is_active)`)
  - `idx_colleges_aishe_code_lower` (`(lower(aishe_code)) WHERE aishe_code IS NOT NULL`)
  - `idx_colleges_normalized_name_trgm` (`USING gin (normalized_name gin_trgm_ops)`)
  - `idx_colleges_university_name_trgm` (`USING gin (lower(university_name) gin_trgm_ops) WHERE university_name IS NOT NULL`)

---

## 3. Application Compatibility Changes

- `src/modules/colleges/types/colleges.types.ts`: Added `InstitutionCategory`, updated `CollegeDTO.universityName` to `string | null`, added optional public fields.
- `src/modules/colleges/repositories/colleges.repository.ts`: Replaced `.select("*")` with explicit literal `PUBLIC_COLLEGE_COLUMNS` (`as const`), preventing exposure of `source_name`, `source_export_date`, `source_record_identifier`, `last_imported_at`, `is_manually_curated`, `acronym_candidates`, `verified_aliases`.
- `src/modules/colleges/components/PublicCollegesDirectory.tsx`: Null-safe rendering of `universityName`.
- `src/modules/students/components/StudentOnboardingWizard.tsx`: Null-safe selection (`c.universityName ?? ""`) and display.
- `src/modules/colleges/__tests__/institution-schema-compatibility.test.ts`: 3 focused regression tests.

---

## 4. Security & RLS Verification

- All **26 / 26** public tables remain `rowsecurity = true` with all **60** RLS policies intact.
- Zero `DISABLE ROW LEVEL SECURITY`, zero `DROP TABLE`, zero weakening of `is_partner` (`DEFAULT false`) or `allowed_email_domains` (`DEFAULT '{}'`).
- Internal import/curation fields excluded from `PUBLIC_COLLEGE_COLUMNS`.

---

## 5. Disposable PostgreSQL 16.16 Verification

| Check | Result |
|---|---|
| Upgrade `16 → 17` migrations (`nexorium_upgrade_test`) | **PASS** |
| Pre-existing partner college preserved (`is_partner`, `is_manually_curated`, `allowed_email_domains`) | `t\|t\|college\|{partner.edu.in}` |
| Standalone `NULL` university + University self-ref inserts | **PASS** (`STANDALONE_AND_UNI_INSERT_OK`) |
| Duplicate AISHE rejected | `True` |
| Invalid `institution_category` rejected | `True` |
| Invalid `establishment_year` (`1200`) rejected | `True` |
| Fresh `17/17` migrations (`nexorium_ci_test`, `nexorium_worker_test`, `nexorium_events_test`) | **PASS** |
| Post-upgrade catalog | `26` tables, `26` RLS-enabled, `60` policies, `29` `colleges` cols, `11` indexes, `citext,pg_trgm,plpgsql` |
| Group A (`nexorium_ci_test`, 49 tests) | **49/49 PASS** (`47.95s`) |
| Group B (`nexorium_worker_test`, 20 tests) | **20/20 PASS** (`23.14s`) |
| Group C (`nexorium_events_test`, 5 tests) | **5/5 PASS** (`3.68s`) |

---

## 6. Rollback Strategy (Manual, Non-Destructive)

1. Before restoring `university_name NOT NULL`, verify `SELECT count(*) FROM public.colleges WHERE university_name IS NULL;` — handle standalone rows explicitly (move/export/backfill) rather than deleting blindly.
2. Drop the 4 new indexes (`idx_colleges_category_active`, `idx_colleges_aishe_code_lower`, `idx_colleges_normalized_name_trgm`, `idx_colleges_university_name_trgm`).
3. Drop the 4 new check constraints.
4. Drop the 16 added columns only after exporting any imported provenance data.
5. Leave `pg_trgm` installed if any other extension/query depends on it.

---

## 7. Remaining Risks & Readiness

- Playwright E2E not rerun in this turn if port `3000` is still held by the user's local QA server (verified `57/57` on prior baseline; no UI redesign or routing change introduced).
- Search endpoint `q` multi-field upgrade (`aishe_code`, `university_name`, `acronym_candidates`) deferred to Phase 07 as specified.
- **Final Verdict:** **`READY FOR PHASE 04 (IDEMPOTENT AISHE IMPORTER)`**
