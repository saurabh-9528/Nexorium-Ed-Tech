# Phase 05 — Full Local AISHE Dataset Rehearsal

**Date:** 2026-12-27
**Branch:** `staging/nexorium-v1` (base commit `0136d58ec3fb8263758d23217e8c006f5bf60ab7`)
**Environment:** Disposable local PostgreSQL `16.16` on `127.0.0.1:55436` (4 isolated DBs, destroyed on exit)
**Scope:** Local full-scale rehearsal of all **72,868** eligible AISHE records. Zero Supabase Cloud access, zero Vercel deployment, zero modifications to migrations 1–19 or raw/processed datasets.

---

## 1. Pre-Flight Importer Fixes Applied

1. **`scripts/aishe/db.ts`:** Stripped NUL bytes (`\0`) in `sqlLiteral` for PostgreSQL UTF-8 safety; added `execSqlFile` (`psql -f`) to stream large SQL files from disk without Node stdin buffering; raised default timeout to `300s` (`600s` for file execution).
2. **`scripts/aishe/importer.ts`:** Switched batch import execution to temp-file streaming (`execSqlFile`) with `SET standard_conforming_strings = on;`; fixed `import_runs.duration_ms` to measure actual DB transaction execution time.
3. **`scripts/aishe/rollback.ts`:** Replaced per-row `psql` subprocess checks (which would spawn 72,868 processes on a full rollback) with a single set-based SQL query + temp-file execution.
4. **Regression test added:** `src/modules/colleges/__tests__/aishe-importer.test.ts` — verifies apostrophes, Unicode, newlines, and NUL-byte stripping in `sqlLiteral`.

---

## 2. Dataset & Checksum Verification

- **Input:** `C:\Users\karti\Nexorium-QA\datasets\aishe\processed\institutions_validated.csv`
- **SHA-256:** `E39FB14A7BC66BA05D3A3148FDD6ADD0B49482048145018CE50E536B32CE341B` (**`manifestMatched: true`**)
- **Review file:** `C:\Users\karti\Nexorium-QA\datasets\aishe\quarantine\manual_review_required.csv` (`367` codes)
- **Counts:** `73,235` validated rows → **`72,868` eligible** + **`367` manual review** (all overlapping validated, `0` overlapping quarantined) + **`0` quarantined** in validated file (`2` missing-district rows remain isolated in `invalid_records.csv`) + **`0` duplicates**.
- **Validation duration:** `1,927 ms` (peak RSS `834.0 MB`).

---

## 3. Rehearsal Execution & Performance Summary

| Step | Result | Duration | Notes |
|---|---|---:|---|
| Fresh migrations (4 DBs × 20 migrations) | **PASS** | — | `nexorium_aishe_rehearsal_test`, `_incr_test`, `_rb_test`, `_pub_test` |
| Full dry-run | **PASS** | `3,058 ms` | `72,868` insert candidates, `0` updates, `0` conflicts, `0` DB mutations |
| First full import (`run_id: 4a49a740-...`) | **PASS** | **`42,518 ms`** | `72,868` inserted, `0` partners, `0` active, `0` curated, `0` non-empty email domains |
| Field-by-field reconciliation (15 fields × 72,868 rows) | **PASS** | `1,449 ms` | **`0` missing, `0` unexpected, `0` mismatches** (1,093,020 comparisons) |
| Second full import (`run_id: 7ee924f7-...`) | **PASS** | `4,811 ms` | `0` inserts, `0` updates, **`72,868` unchanged**, `0` UUID changes, `0` timestamp changes |
| Incremental & protection tests (`nexorium_aishe_incr_test`) | **PASS** | — | Partner/curated preserved, row updated, null kept, category conflict & older dataset rejected (`2` conflicts logged) |
| Full 72,868-row rollback dry-run | **PASS** | `749 ms` | `72,867` revertible, `1` refused (`C-10: protected_curated_or_partner`), DB count still `72,868` |
| Full 72,868-row rollback execute | **PASS** | **`13,425 ms`** | `72,867` deleted, `1` protected row preserved (`remaining=1`) |

---

## 4. Mandatory Institution & Exclusion Checks

| AISHE Code | Expected | In DB | Notes |
|---|---|---|---|
| `C-46076` | Present (`college`) | **Yes** | `MORADABAD INSTITUTE OF TECHNOLOGY, MORADABAD.` (UP / Moradabad, `U-0549`, `is_partner=false`, `is_active=false`) |
| `U-0544` | Present (`university`) | **Yes** | `Teerthanker Mahaveer University, Moradabad` (UP / Moradabad, self-ref `U-0544`) |
| `U-0549` | Present (`university`) | **Yes** | `Dr.A.P.J. ABDUL KALAM TECHNICAL UNIVERSITY ,LUCKNOW` (UP / Lucknow, self-ref `U-0549`) |
| `S-16728` | Excluded (quarantined) | **No** | Confirmed absent |
| `S-17419` | Excluded (quarantined) | **No** | Confirmed absent |
| 367 manual-review codes | Excluded | **0 present** | All 367 confirmed excluded |

**Category counts in DB:** `college`: **`54,264`**, `standalone`: **`17,165`** (all `17,165` have `university_name IS NULL`), `university`: **`1,439`** (all `1,439` self-reference `university_aishe_code = aishe_code`).
**Top 5 states:** Uttar Pradesh (`13,351`), Maharashtra (`8,701`), Karnataka (`7,243`), Rajasthan (`5,908`), Tamil Nadu (`4,146`). Full 36-state/UT breakdown saved in `C:\Users\karti\Nexorium-QA\datasets\aishe\reports\phase05\rehearsal-report.json`.

---

## 5. Storage Measurements (`nexorium_aishe_rehearsal_test`)

| Relation / Metric | Size (Bytes) | Size (MB) |
|---|---:|---:|
| `public.colleges` table | `36,716,544` | `35.0 MB` |
| `public.colleges` indexes | `38,846,464` | `37.0 MB` |
| `public.colleges` total | `75,563,008` | `72.1 MB` |
| `institution_import.import_changes` | `36,241,408` | `34.6 MB` |
| `institution_import.import_runs` | `32,768` | `0.03 MB` |
| Total database size | `122,403,863` | **`116.7 MB`** |

---

## 6. Local Publication Simulation & Search Benchmarks (`nexorium_aishe_pub_test`)

- Before local publication: **`0`** active/visible institutions.
- After local publication: **`72,868`** active/visible institutions, **`0`** partners (`is_partner = false` preserved).

| Query | Supported | Median (ms) | P95 (ms) | Plan |
|---|---|---:|---:|---|
| `Moradabad Institute of Technology` | Yes | `13.20` | `19.16` | `Limit -> Bitmap Heap Scan` |
| `Moradabad` | Yes | `4.13` | `7.28` | `Limit -> Bitmap Heap Scan` |
| `Teerthanker Mahaveer University` | Yes | `8.97` | `14.70` | `Limit -> Bitmap Heap Scan` |
| `Engineering` | Yes | `0.40` | `7.35` | `Limit -> Seq Scan` |
| `University` | Yes | `5.08` | `5.09` | `Limit -> Bitmap Heap Scan` |
| `Medical` | Yes | `0.11` | `0.81` | `Limit -> Seq Scan` |
| `Polytechnic` | Yes | `1.13` | `2.45` | `Limit -> Seq Scan` |
| `state = 'Uttar Pradesh'` | Yes | `0.62` | `1.29` | `Limit -> Seq Scan` |
| `state = 'Delhi'` | Yes | `0.70` | `0.74` | `Limit -> Bitmap Heap Scan` |
| `state = 'Maharashtra'` | Yes | `0.11` | `0.15` | `Limit -> Seq Scan` |
| `MIT` (acronym) | No (Phase 07) | `5.77` | `6.11` | `Limit -> Bitmap Heap Scan` |
| `TMU` (acronym) | No (Phase 07) | `3.21` | `4.32` | `Limit -> Bitmap Heap Scan` |
| `C-46076` (AISHE code lookup) | No (name search) | `0.14` | `0.17` | `Limit -> Index Scan (colleges_aishe_code_key)` |

---

## 7. PostgREST / Local Supabase Verification Status

- `supabase` CLI **`3.8.0`** is installed under `C:\Users\karti\Nexorium-QA\node_modules\.bin\supabase.cmd`.
- Docker CLI **`29.10.2`** is installed, **but the Docker Desktop engine is not running** (`failed to connect to the docker API at npipe:////./pipe/dockerDesktopLinuxEngine`).
- Therefore, **live PostgREST verification was blocked** and is reported separately from PostgreSQL `16.16` verification.

---

## 8. Remaining Risks & Licensing Status

1. **Licensing prerequisite:** Official AISHE commercial/redistribution reuse terms remain `PENDING VERIFICATION` (from Phase 02B). Do not publish imported records to production/cloud until confirmed.
2. **PostgREST verification:** Pending Docker Desktop startup or staging cloud rehearsal.
3. **367 manual-review records:** Intentionally excluded until reviewed (155 incomplete university codes, 28 affiliation discrepancies, etc.).
4. **Acronym & AISHE-code search:** Deferred to Phase 07.
5. **Peak Node RSS:** `834 MB` during full CSV load (safe locally; streaming CSV reader can reduce footprint further if ever run in small containers).

## 9. Regression Test Results

- `npm run typecheck`: **Exit 0**
- `npm run lint`: **Exit 0** (0 errors, 0 warnings)
- `npm run fixtures:hls:verify`: **Exit 0**
- `npm test`: **66 passed | 10 skipped (76 files), 409 passed | 74 skipped (483 tests)** (`+1` new `sqlLiteral` regression test)
- `npm run build`: **Exit 0**, **62/62 static pages**, `ƒ Proxy (Middleware)`, 0 warnings
- `npm run test:e2e -- --workers=2`: **57/57 PASSED** (`58.1s`, HLS fixtures reused in `349ms`)

## 10. Phase 06 Readiness Verdict

**`PARTIALLY READY`** — Full 72,868-row local PostgreSQL `16.16` import, 1,093,020 field comparisons (0 mismatches), idempotency, incremental updates, full 72,868-row rollback, and search benchmarks all passed. Live PostgREST verification (Docker daemon stopped) and official AISHE licensing verification remain open prerequisites before Phase 06 cloud import/publication.
