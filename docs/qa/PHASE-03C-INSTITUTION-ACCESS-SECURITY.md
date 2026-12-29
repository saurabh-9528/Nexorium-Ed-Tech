# Phase 03C — Institution Directory Column-Level Access Control & Security Verification

**Date:** 2026-12-27
**Branch:** `staging/nexorium-v1`
**HEAD Baseline:** `0136d58ec3fb8263758d23217e8c006f5bf60ab7`
**Migration Added:** `supabase/migrations/20261227000005_phase03c_colleges_column_acl.sql`
**Scope:** Least-privilege column-level ACL hardening for `public.colleges`. Zero Supabase Cloud writes. Zero AISHE data imported.

---

## 1. Column Classification

- **Public/client-readable (`GRANT SELECT (...) TO anon, authenticated`, 19 columns):**
  `id`, `name`, `normalized_name`, `aishe_code`, `university_name`, `state`, `district`, `city`, `is_partner`, `is_active`, `institution_category`, `institution_type`, `management_type`, `university_aishe_code`, `university_type`, `website_url`, `establishment_year`, `location_type`, `pin_code`
- **Restricted to `service_role` only (internal / privileged):**
  `allowed_email_domains`, `source_name`, `source_export_date`, `source_record_identifier`, `last_imported_at`, `is_manually_curated`, `acronym_candidates`, `verified_aliases`, `created_at`, `updated_at`
- **Write privileges (`INSERT`, `UPDATE`, `DELETE`, `TRUNCATE`):**
  Revoked from `PUBLIC`, `anon`, and `authenticated`. Retained for `service_role` (and `SECURITY DEFINER` RPCs such as `approve_college_addition_request`).

---

## 2. Before vs After Privilege Matrix (Disposable PG 16.16)

> Note: Plain PostgreSQL with `bug017-bootstrap.sql` does not replicate Supabase Cloud's default broad `public` table grants (`BEFORE_ACL` shows `false`). On Supabase Cloud, default grants expose all table columns to `anon`/`authenticated` unless explicitly revoked, making this migration essential defense-in-depth.

| Role / Privilege | Before (Plain PG Bootstrap) | After (`20261227000005`) |
|---|---|---|
| `anon` `SELECT (name)` | `false` | **`true`** |
| `anon` `SELECT (source_name, source_export_date, is_manually_curated, last_imported_at, acronym_candidates, verified_aliases, allowed_email_domains)` | `false` | **`false` (DENIED)** |
| `anon` `INSERT / UPDATE / DELETE` | `false` | **`false` (DENIED)** |
| `authenticated` `SELECT (name)` | `false` | **`true`** |
| `authenticated` `SELECT (source_name, allowed_email_domains)` | `false` | **`false` (DENIED)** |
| `authenticated` `INSERT / UPDATE` | `false` | **`false` (DENIED)** |
| `service_role` `SELECT (source_name, allowed_email_domains)` | `false` | **`true`** |
| `service_role` `INSERT` | `false` | **`true`** |

---

## 3. Functional Role & RLS Checks (PG 16.16)

| Check | Result |
|---|---|
| `SET ROLE anon; SELECT name FROM public.colleges;` (active + inactive rows inserted) | **`Active Public` only** (inactive hidden by RLS) |
| `SET ROLE anon; SELECT source_name FROM public.colleges;` | **DENIED** (`ANON_SELECT_SOURCE_DENIED=True`) |
| `SET ROLE authenticated; SELECT allowed_email_domains FROM public.colleges;` | **DENIED** (`AUTH_SELECT_DOMAINS_DENIED=True`) |
| `SET ROLE authenticated; UPDATE public.colleges SET is_partner = true;` | **DENIED** (`AUTH_UPDATE_PARTNER_DENIED=True`) |

---

## 4. Verification Summary

- **SQL Privilege Verification (PG `16.16`):** **PASS** (19/19 fresh migrations on all 3 CI DBs; upgrade 18 → 19 on `nexorium_acl_test`).
- **Local PostgREST Verification:** **NOT EXECUTED** (no Docker / Supabase CLI installed locally).
- **Existing DB Tests (19-migration schema):** **74/74 PASS** (Group A: 49/49 `51.92s`, Group B: 20/20 `21.67s`, Group C: 5/5 `4.07s`).
- `npm run typecheck` (pre- & post-build): **Exit 0**
- `npm run lint`: **Exit 0**
- `npm test`: **65 passed | 10 skipped (75 files), 403 passed | 74 skipped (477 tests)** (`13.78s`)
- `npm run build`: **Exit 0**, **62/62 static pages**, `ƒ Proxy (Middleware)`, 0 warnings
- `npm run test:e2e -- --workers=2`: **57/57 PASSED** (`1.0m`, HLS fixtures reused in `474ms`)

---

## 5. Rollback Strategy

If direct client access to any restricted column is ever needed, grant only that specific column via a new forward migration rather than re-granting `ALL`. All existing policies and data remain intact.

## 6. Phase 04 Readiness Verdict

**`READY FOR PHASE 04 (IDEMPOTENT AISHE IMPORTER)`**
