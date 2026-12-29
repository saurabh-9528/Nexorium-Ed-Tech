# Phase 05B — Actual Local Supabase Integration & PostgREST Verification

**Date:** 2026-12-27
**Branch:** `staging/nexorium-v1` (base commit `0136d58ec3fb8263758d23217e8c006f5bf60ab7`)
**Supabase Stack:** Dedicated isolated **`Nexorium-Phase05B`** (`http://127.0.0.1:55321`, DB `127.0.0.1:55322`, Mailpit `127.0.0.1:55324`) — PostgreSQL **`17.12`**, **`20`** migrations, **`29`** `colleges` columns, **`4`** `institution_import` tables, **`60`** RLS policies. Separate `Nexorium-QA` stack untouched.
**Evidence Report:** `C:\Users\karti\Nexorium-Phase05B\reports\postgrest-auth-report.json`
**Scope:** Synthetic fixtures only. Zero real AISHE import, zero Supabase Cloud access, zero source code changes, zero commits/pushes.

---

## 1. Live PostgREST Column-Level & RLS Permission Matrix

| Role | 19 Public Cols | Visible Rows (of 7) | `SELECT *` | 8 Internal Cols | `institution_import.import_runs` | Write (`POST`/`PATCH`) |
|---|---:|---:|---:|---:|---:|---:|
| `anon` | **`200`** | **`5`** (active only) | **`401`** | **`401`** (all 8 denied) | **`406`** (unexposed) | **`401`** (`POST`) |
| `student` (JWT) | **`200`** | **`5`** (active only) | **`403`** | **`403`** (all 8 denied) | **`406`** (unexposed) | **`403`** (`PATCH is_partner`) |
| `platform_admin` (JWT) | **`200`** | **`7`** (incl. inactive) | **`403`** | **`403`** (all 8 denied) | **`406`** (unexposed) | — |
| `service_role` | **`200`** | **`7`** (all rows) | **`200`** | **`200`** (all 8 allowed) | **`406`** (unexposed) | — |

The 8 verified restricted internal columns are: `source_name`, `source_export_date`, `source_record_identifier`, `last_imported_at`, `is_manually_curated`, `allowed_email_domains`, `acronym_candidates`, `verified_aliases`.

---

## 2. Live GoTrue Auth & Mailpit Results

- Invalid login: **`400`**
- Student login: **`200`**
- Refresh token rotation: **`200`**
- Admin login (`platform_admin`): **`200`**
- Password recovery (`POST /auth/v1/recover`): **`200`** (**Mailpit captured email on `127.0.0.1:55324`**)
- Logout: **`204`**

---

## 3. Live PostgREST Search, Onboarding & Admin Checks

- **Search (anon PostgREST):** partial match `5`, `state=Uttar Pradesh` `3`, `district=Moradabad` `2`, empty `0`, paginated `limit=2` `2`, inactive & unpublished **excluded (`true`)**.
- **Onboarding persistence:** Path A (`partner_college`), Path B (`non_partner_college`), Standalone (**`university_name IS NULL` confirmed**), University self-reference, Path C `college_addition_requests` insert (**all PASS**).
- **Admin:** `platform_admin` JWT read `college_addition_requests` → **`200`** (`1` row).
- **Blocked/stopped service noted accurately:** `supabase_storage_Nexorium-Phase05B` is stopped in this stack, so Storage-dependent ID-document upload endpoints were not executed.

---

## 4. Importer Failure Recovery (Disposable PG 16.16)

- `invalidCsvRejected`: **`true`**
- `invalidManifestRejected`: **`true`**
- `transactionFailure`: **`txFailed: true`**, `afterFailCount: 0`, `failedRunStatus: "failed"`, **`noPartialWrites: true`**
- `subsequentValidImport`: **`inserted: 3`**
- `concurrentImports` (advisory lock): **`c1: 1`, `c2: 1`**
- `rollbackProtection`: **`reverted: 1`**, **`refused: 2`** (preserved manually curated `C-9003` and student-referenced `C-9004`)

---

## 5. Full Database Regression Suite (Disposable PG 16.16)

| Group | Result | Duration |
|---|---|---:|
| Group A (7 files + `notification-outbox.db.test.ts`) | **`49/49 PASS`** | `42.94s` + `0.3s` |
| Group B (`notification-worker.db.test.ts`, empty isolated DB) | **`20/20 PASS`** | `18.62s` |
| Group C (`business-events.db.test.ts`) | **`5/5 PASS`** | `2.59s` |
| **Total DB-backed tests** | **`74/74 PASS`** | — |

---

## 6. Application Regression Baseline (Unchanged Source in Phase 05B)

No application source files were modified in Phase 05B; verified baseline from Phase 05 remains:
- `npm run typecheck`: **Exit 0**
- `npm run lint`: **Exit 0**
- `npm run fixtures:hls:verify`: **Exit 0**
- `npm test`: **409 passed | 74 skipped (483 tests)**
- `npm run build`: **Exit 0** (`62/62` static pages, `ƒ Proxy (Middleware)`, 0 warnings)
- `npm run test:e2e -- --workers=2`: **57/57 PASSED** (`58.1s`)

---

## 7. Cleanup Verification

- All synthetic Phase 05B fixtures removed by tracked UUID from `Nexorium-Phase05B`.
- Final counts: **`colleges: 0`**, **`users: 0`**, **`college_addition_requests: 0`**.
- Both Docker stacks (`Nexorium-Phase05B` and `Nexorium-QA`) left running; no Docker volumes deleted.

---

## 8. Remaining Prerequisites & Verdict

1. **Licensing prerequisite:** Official AISHE commercial/redistribution reuse terms remain **`PENDING VERIFICATION`** (from Phase 02B).
2. **Storage-dependent flows:** `supabase_storage_Nexorium-Phase05B` is stopped in this stack, so ID-document signed-URL/upload flows were not tested live.
3. **Browser-based full Next.js app E2E against live Supabase:** API/PostgREST/Auth/Mailpit verified live; full UI against `127.0.0.1:3200` remains optional follow-up if needed.

**Verdict:** **`PARTIALLY READY`** — Live PostgREST column ACLs, RLS, GoTrue Auth, Mailpit, onboarding (including standalone `NULL` university), all **74/74** DB regression tests, and importer failure recovery are all verified and green. Official AISHE licensing confirmation remains the primary gate before Phase 06 cloud publication.
