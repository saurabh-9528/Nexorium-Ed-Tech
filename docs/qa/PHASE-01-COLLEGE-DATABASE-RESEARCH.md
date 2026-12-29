# Phase 01 — All India College Database Research & Integration Readiness Audit

**Date:** 2026-12-27
**Repository:** `https://github.com/saurabh-9528/Nexorium-Ed-Tech`
**Branch:** `staging/nexorium-v1`
**Live Deployment:** `https://nexorium-ed-tech.vercel.app`
**Mode:** Research & audit only (zero code, migration, database, or import changes)

---

## 1. Executive Summary

`public.colleges` currently contains zero records on the deployed Supabase Cloud database, blocking student onboarding via Path A (partner college selection) and Path B (non-partner directory search).

The **recommended authoritative primary dataset** is the **All India Survey on Higher Education (AISHE)** Institutional Directory published by the **Ministry of Education, Government of India**, sourced via **data.gov.in** (under the **Government Open Data License — India (GODL)**, which explicitly permits commercial reuse with attribution) or the official **AISHE portal** (`https://aishe.gov.in`). It provides the canonical `aishe_code` (`C-xxxxx` for colleges, `U-xxxx` for universities) that matches the existing `UNIQUE` column in `public.colleges`.

Before importing `45,000+` institutions in Phase 02, two improvements are recommended:
1. Add optional provenance/classification columns (`institution_type`, `management_type`, `pin_code`, `website_url`, `establishment_year`, `source_name`, `source_year`, `source_url`, `search_aliases`).
2. Upgrade `searchColleges()` and add a `pg_trgm` GIN index so partial, case-insensitive, AISHE-code, acronym, and university searches remain fast at scale.

**Dataset Acquisition Status:** **NOT DOWNLOADED in this session** — direct bulk CSV/Excel downloads require manual browser acquisition (or a registered `data.gov.in` API key) and this execution environment has no outbound bulk-download access. No fake or synthetic records were created.

**Final Readiness Verdict:** **`READY FOR PHASE 02 WITH MANUAL OFFICIAL DATASET ACQUISITION`**

---

## 2. Repository Findings

Inspected files:
- `supabase/migrations/20261203000001_phase1_core_rls.sql` (`public.colleges` definition & indexes)
- `supabase/migrations/20261227000002_batch03_atomic_college_approval.sql` (`approve_college_addition_request` RPC)
- `src/app/api/v1/colleges/route.ts` (`GET /api/v1/colleges`)
- `src/modules/colleges/repositories/colleges.repository.ts`
- `src/modules/colleges/schemas/colleges.schema.ts`
- `src/modules/colleges/services/colleges.service.ts`

### Existing `public.colleges` Schema
| Column | Type | Constraints / Default |
|---|---|---|
| `id` | `uuid` | `PRIMARY KEY DEFAULT gen_random_uuid()` |
| `name` | `text` | `NOT NULL` |
| `normalized_name` | `text` | `NOT NULL` |
| `aishe_code` | `varchar(32)` | `UNIQUE` (nullable) |
| `university_name` | `text` | `NOT NULL` |
| `state` | `text` | `NOT NULL` |
| `district` | `text` | `NOT NULL` |
| `city` | `text` | nullable |
| `is_partner` | `boolean` | `NOT NULL DEFAULT false` |
| `allowed_email_domains` | `text[]` | `NOT NULL DEFAULT '{}'` |
| `is_active` | `boolean` | `NOT NULL DEFAULT true` |
| `created_at` / `updated_at` | `timestamptz` | `NOT NULL DEFAULT now()` |

Existing indexes: `idx_colleges_state_district`, `idx_colleges_normalized_name`, `idx_colleges_is_partner`.

### Normalization & Duplicate Prevention
- `normalizeCollegeName(name)` performs `name.trim().toLowerCase().replace(/\s+/g, " ")`.
- `approve_college_addition_request` deduplicates by `(normalized_name, lower(state), lower(district))` OR `aishe_code`.
- No bulk import or seed script currently exists in the repository.

### Search Audit Findings (`colleges.repository.ts:127-146`)
- Supports `state`, `district`, `universityName`, `isPartner`, `q`, `page`, `limit` (max 50).
- **Gap 1:** `q` only runs `ilike("name", "%q%")` — does not match `aishe_code`, `university_name`, `city`, or acronyms (e.g., `"MIT"` will not match `"Moradabad Institute of Technology"`).
- **Gap 2:** Leading-wildcard `ILIKE` has no `pg_trgm` GIN index, which causes sequential scans on 45k+ rows.
- **Gap 3:** Orders by `is_partner DESC, name ASC` (good for keeping partner colleges first).

---

## 3. Official Dataset Comparison

| Source | Official URL | Format / Access | Approx. Scope | License / Commercial Reuse | Notes |
|---|---|---|---|---|---|
| **AISHE (Ministry of Education)** | `https://aishe.gov.in` | Directory of Institutions web portal; Excel compilations via Final Reports | All India universities, colleges, standalone institutions | Government of India public data | Canonical source of `aishe_code` (`C-xxxxx`, `U-xxxx`). Best primary source. |
| **data.gov.in (OGD India)** | `https://data.gov.in` | CSV, XLS/XLSX, JSON, REST API (free API key) | Mirrors AISHE & state/ministry catalogs | **GODL — India** (worldwide, royalty-free, commercial & non-commercial reuse with attribution) | Cleanest licensing & machine-readable automation path. |
| **AICTE** | `https://www.aicte-india.org/dashboard` | Web dashboard & reports | Engineering, management, polytechnic | Public regulatory disclosures | Useful secondary enrichment for technical institutes. |
| **UGC** | `https://www.ugc.gov.in` | PDF / Excel lists by category (Central, State, Private, Deemed) | Recognized universities only | Public regulatory disclosures | Useful secondary enrichment for university records (`U-xxxx`). |

*No unverified direct download URLs or fabricated record counts are claimed.*

---

## 4. Target Institution Spot-Check (Web Search Evidence)

| Institution | Reported AISHE Code | Status |
|---|---|---|
| **Moradabad Institute of Technology (MIT)** | `C-46076` (reported in public directory search results) | Must be verified inside the downloaded official AISHE file prior to import |
| **Teerthanker Mahaveer University (TMU)** | `U-0544` (reported in public directory search results) | Must be verified inside the downloaded official AISHE file prior to import |

Note: Because TMU is a **University** (`U-0544`), Phase 02 must import **both** the AISHE **Colleges** directory (`C-*`) **and** the **Universities** directory (`U-*`) into `public.colleges` (or clarify university inclusion) so students at universities can onboard via Path B.

---

## 5. Database Compatibility & Proposed Additive Migration

| Required Field | Current Column | Status | Proposed Addition |
|---|---|---|---|
| College name | `name` | Compatible | — |
| Normalized name | `normalized_name` | Compatible | — |
| AISHE code | `aishe_code` (`UNIQUE`) | Compatible | Normalize uppercase & trim before upsert |
| University affiliation | `university_name` | Compatible | Use institution's own name for Universities (`U-*`) |
| State / District / City | `state`, `district`, `city` | Compatible | Normalize state/district casing |
| Institution type | — | Missing | `institution_type text` (e.g. `university`, `college`, `standalone`) |
| Govt / Private / Aided | — | Missing | `management_type text` |
| PIN code | — | Missing | `pin_code varchar(10)` |
| Official website | — | Missing | `website_url text` |
| Establishment year | — | Missing | `establishment_year smallint` |
| Source provenance | — | Missing | `source_name text`, `source_year varchar(16)`, `source_url text` |
| Acronym / alias search | — | Missing | `search_aliases text[] NOT NULL DEFAULT '{}'` |
| Trigram search index | — | Missing | `CREATE EXTENSION IF NOT EXISTS pg_trgm;` + GIN index on `normalized_name`, `aishe_code`, `university_name` |

---

## 6. Business Rules & Safe Import Architecture

1. **Strict defaults on import:** `is_partner = false`, `allowed_email_domains = '{}'`, `is_active = true`.
2. **Government recognition ≠ Nexorium partnership.**
3. **Preserve manual curation:** `ON CONFLICT (aishe_code) DO UPDATE` must **never** overwrite `is_partner`, `allowed_email_domains`, `is_active` (if manually deactivated), or manually verified fields unless explicitly flagged.
4. **Preserve Path C:** Unlisted college requests (`college_addition_requests`) and `approve_college_addition_request` continue untouched.
5. **Two-step import pipeline (for Phase 02):**
   - Step 1: Parse & validate official CSV/Excel locally into a normalized staging report (count rows, duplicates, missing `state`/`district`/`aishe_code`, confirm `C-46076` and `U-0544`).
   - Step 2: Dry-run mode → transactional chunked upsert (`500`–`1000` rows/batch) → audit log summary + rollback-safe `source_year`/`source_name` tagging.
6. **Student safety:** Importing colleges never auto-approves students or trusts email domains.

---

## 7. Search & UX Improvement Recommendations (Phase 02/03)

- Extend `q` filter to match `name`, `aishe_code`, `university_name`, `city`, and `search_aliases` (or a generated `tsvector`/trigram column).
- Add `pg_trgm` GIN indexes for fast sub-50ms partial matching at 45k–55k rows.
- Keep `is_partner DESC, name ASC` ordering and existing pagination (`limit <= 50`).
- Verify onboarding UI displays clear loading indicators, `"No colleges found — request your college (Path C)"` empty state, and graceful API error handling.

---

## 8. Licensing Assessment

- **GODL — India** (data.gov.in) permits **commercial and non-commercial use, adaptation, and redistribution** provided attribution is retained (e.g., *"Institution directory sourced from AISHE / Ministry of Education via data.gov.in under GODL — India"*).
- Do **not** scrape third-party aggregator sites (e.g., CollegeDunia, Shiksha, Scribd) — licensing forbids commercial reuse.

---

## 9. Risks & Blockers

| Risk / Blocker | Severity | Mitigation |
|---|---|---|
| Bulk AISHE CSV/Excel not downloaded automatically in this session | High (operational) | Operator downloads official Colleges + Universities Excel/CSV from `aishe.gov.in` or `data.gov.in` for Phase 02 |
| Universities (`U-*`) excluded if only Colleges (`C-*`) list is imported | High | Include both Colleges and Universities lists |
| Acronym / partial search missing & no `pg_trgm` index | Medium | Add `pg_trgm` GIN index & multi-field search in Phase 02 |
| State/district spelling variance (e.g., `Orissa` vs `Odisha`) | Medium | Build deterministic normalization table during Phase 02 ETL |
| Duplicate records without `aishe_code` | Medium | Quarantine rows missing `aishe_code` for manual review |

---

## 10. Implementation Roadmap (Post-Approval)

1. **Manual Data Acquisition:** Download official AISHE **Colleges** + **Universities** files from `aishe.gov.in` or `data.gov.in` (and record exact release year & file SHA-256).
2. **Phase 02 (Schema + ETL + Search):**
   - Add additive migration for provenance/type columns + `pg_trgm` GIN index.
   - Build idempotent Node.js CLI importer with `--dry-run`, validation report, and non-destructive upsert (`is_partner = false`).
   - Run automated quality checks (including exact verification of `MIT Moradabad / C-46076` and `TMU / U-0544`).
   - Update `colleges.repository.ts` search filter to cover `name`, `aishe_code`, `university_name`, `city`, and aliases.
3. **Phase 03 (Staging Import & Onboarding QA):** Test on disposable PG 16 → staging Supabase Cloud → verify Path A, Path B, and Path C onboarding → promote to production.

---

## 11. Final Readiness Verdict

**`READY FOR PHASE 02 (PENDING OFFICIAL BULK DATASET DOWNLOAD)`**

Stopped immediately after Phase 01: no source code modified, no database or Supabase Cloud writes, no migrations executed, no data imported, no commits, no pushes, and no deployments.
