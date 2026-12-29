# Phase 07 — Advanced College Search, Final Optimization & Performance Verification

**Date:** `2026-12-29`
**Branch:** `staging/nexorium-v1`
**Status:** **`VERIFIED WITH DOCUMENTED CAVEATS`** (Phase 08B re-verification supersedes the earlier Phase 07 report)
**Cloud State:** _Not accessed in Phase 08B._ Cloud database migrations 1–28 were already applied and verified by the project owner; only migration 29 is expected to be pending. Verify live with `supabase migration list` before any push.

> **Phase 08B evidence correction (2026-12-29):** The original Phase 07 report cited results from a `benchmark-phase07.mjs` script and older regression counts that were **not present / not reproducible** in the repository at Phase 08B start. Running `node benchmark-phase07.mjs` failed with `Cannot find module ... benchmark-phase07.mjs` (exit 1). This document has been rewritten to report only evidence that was actually reproduced in Phase 08B on local synthetic data. Earlier figures (e.g., `5.26 ms` exact-code lookup, `442` unit tests, `64` E2E tests, `79` DB tests, `28` migrations) are **superseded** and must not be cited.

---

## 1. Pending Migrations (Local Only — NOT Applied to Cloud)

Local repository now contains `29` migrations (26 prior + 27/28/29). Cloud migrations 1–28 were already applied by the project owner; only migration 29 is pending. Migration 29 was applied only to disposable local PostgreSQL 17 databases in Phase 08B:

- `27`: [20261229000001_phase07_advanced_college_search.sql](../../supabase/migrations/20261229000001_phase07_advanced_college_search.sql) — `pg_trgm` extension, trigram indexes, 10-tier ranked search RPC.
- `28`: [20261229000002_phase07b_search_fast_path.sql](../../supabase/migrations/20261229000002_phase07b_search_fast_path.sql) — composite `(lower(state), institution_category, name, id)` active-only index; exact-code and filter-only fast paths.
- `29`: [20261229000003_phase07c_search_security_hardening.sql](../../supabase/migrations/20261229000003_phase07c_search_security_hardening.sql) — preserves the exact signature/ranking/filter semantics while making the RPC `SECURITY INVOKER`, pinning `search_path = ''`, schema-qualifying objects with quoted dynamic `pg_trgm` schema for `similarity()`, revoking `EXECUTE` from `PUBLIC`, `anon`, and `authenticated`, and granting `EXECUTE` only to `service_role`.

Historical migrations were not edited. Cloud must not be modified until explicitly approved; see [CLOUD-MIGRATION-RUNBOOK.md](../operations/CLOUD-MIGRATION-RUNBOOK.md).

---

## 2. Synthetic Performance Benchmark (Local PostgreSQL 17, Phase 08B)

Recreated as a new forward-only synthetic harness: `scripts/qa/phase07-college-search-verify.mjs`. It seeds disposable local PG17 databases with deterministic **synthetic** institutions only (no AISHE data), compares the legacy migration-27 schema against the current migration-28+29 schema, and records median / P95 over 7 runs after 1 warm-up (approximate readings on a shared Windows host — not a production SLA).

### 2.1 100,000 Synthetic Rows

| Query | Legacy schema (migration 27 only) | Current (migrations 28 + 29) |
|---|---:|---:|
| Exact AISHE code | 970.23 / 1071.74 ms | **26.98 / 37.38 ms** |
| Text + state | 405.05 / 464.19 ms | **258.01 / 356.32 ms** |
| Category + state | 156.10 / 201.09 ms | **51.71 / 70.77 ms** |
| State + district | 121.93 / 210.15 ms | **54.51 / 64.88 ms** |

Median / P95 in ms.

### 2.2 Scaling Summary (median ms, current schema)

| Rows | Exact code | Text + state | Category + state | State + district |
|---:|---:|---:|---:|---:|
| 100 | 32.62 | 23.71 | 23.63 | 29.37 |
| 1,000 | 26.99 | 30.17 | 30.52 | 30.52 |
| 10,000 | 21.18 | 50.20 | 27.67 | 29.73 |
| 75,000 | 22.80 | 161.19 | 48.54 | 60.37 |
| **100,000** | **26.98** | **258.01** | **51.71** | **54.51** |

### 2.3 Correctness Parity at 100,000 Rows

For all four queries, returned IDs and totals matched the legacy migration-27 implementation:

- Exact code: 1 row, total `1`.
- Text + state: 20 page rows, total `10000`.
- Category + state: 20 page rows, total `10000`.
- State + district: 20 page rows, total `2000`.

### 2.4 Concurrency at 100,000 Rows

- 8 workers × 12 queries = **96 queries**.
- Wall time `1460.35 ms` → **65.74 queries/sec**.
- Server-side query time: median `19.33 ms`, P95 `354.51 ms`, min `0.48 ms`, max `385.41 ms`.

### 2.5 Target Comparison (100,000 rows)

| Query | Prior Target (median / P95) | Measured (median / P95) | Assessment |
|---|---|---|---|
| Exact AISHE code | < 20 / < 50 ms | 26.98 / 37.38 ms | P95 met; **median above the 20 ms target** on this host |
| Category + state | < 100 / < 200 ms | 51.71 / 70.77 ms | Met |
| Text + state | < 150 / < 300 ms | 258.01 / 356.32 ms | **Not met** on this host (still ~1.6× faster than legacy median) |
| State + district | — | 54.51 / 64.88 ms | Acceptable |

These are local synthetic measurements, not production guarantees. Onboarding/launch-scale datasets are far smaller than 100k rows, and the repository keeps a parameterized fallback if migrations 27–29 are not yet applied. If public traffic or dataset size grows, consider further optimization, a public-search rate limit, and a `page` upper bound.

---

## 3. Synthetic Functional Matrix — 50/50 PASS

Verified on disposable PG16 database (`NEXORIUM_PHASE07_MATRIX=1`, synthetic dataset: 80 institutions, 79 active) using `scripts/qa/phase07-college-search-verify.mjs`:

- **50 / 50 cases passed.**
- Coverage: exact AISHE code fast path, ranked text/name/alias/acronym/fuzzy searches, state/district/category/type/management/partner filters, active-only restriction (inactive institutions never returned), pagination + total count preservation (including offset past end), and absence of private/internal columns in public search projections (`allowed_email_domains` and internal curation/provenance fields are not exposed).

---

## 4. Database Optimization & Security Hardening

- **Migration 28** adds the composite active-only index and splits the RPC into three branches with identical semantics:
  1. Exact AISHE code fast path → B-tree lookup on lower-cased code.
  2. Filter-only browse fast path → skips trigram `similarity()` and alias `unnest()`.
  3. General 10-tier ranked text/alias/acronym/fuzzy search.
- **Migration 29** hardens the RPC without changing results: `SECURITY INVOKER`, `SET search_path = ''`, schema-qualified references, quoted dynamic schema for `pg_trgm`, `EXECUTE` revoked from `PUBLIC`, `anon`, `authenticated`, granted only to `service_role`. Asserted by `src/modules/colleges/__tests__/college-approval.db.test.ts` on a fresh 29-migration database.
- Repository hardening (`src/modules/colleges/repositories/colleges.repository.ts`): explicit public vs internal column projections (public directory responses exclude internal fields), RPC past-end offset preserves `total`, fallback `.or()` reuses the search normalization/sanitization whitelist.

---

## 5. Onboarding Search Integration

`src/modules/students/components/StudentOnboardingWizard.tsx` includes:
- 300 ms debounced search-as-you-type (Path A and Path B).
- `AbortController` cancellation and stale-response protection.
- Loading spinner and clear search button.
- Accessible `role="listbox"` / `role="option"` keyboard navigation (ArrowDown, ArrowUp, Enter, Escape).
- Selected institution summary banner with `Change` action.
- No-results guidance linking to **Path C: College Not Listed**.
- Standalone `universityName: null` clearing and Path A/B/C verification rules preserved.

---

## 6. Phase 08B Fresh Regression Evidence (`2026-12-29`)

| Check | Result |
|---|---|
| `npm run typecheck` | **Exit 0** |
| `npm run lint` | **Exit 0** (0 errors, 0 warnings) |
| `npm run fixtures:hls:verify` | **Exit 0** (640×360 + 1280×720 H.264/AAC 24 fps, 48 kHz, 24 s, 6 segments; en/hi captions) |
| `npm test` | **Exit 0** — `70 passed \| 13 skipped` files (83); **450 passed \| 80 skipped** tests (530), 33.69 s |
| `npm run build` | **Exit 0** — **68/68** static pages generated |
| `npm run test:e2e -- --workers=2` | **Exit 0** — **66 passed (1.4 m)**, 0 failed/skipped |
| Fresh disposable PG16 with all **29** migrations — DB suites | **76 / 76 PASS**: Group A 51/51 (10 files, 57.34 s), Group B 5/5 (6.08 s, `NEXORIUM_EVENT_INTEGRATION=1`), Group C 20/20 (28.06 s, `NEXORIUM_ISOLATED_OUTBOX=1`) |
| New Phase 07 UI evidence spec | `tests/e2e/phase07-search-evidence.spec.ts` — **2/2 passed**; 4 synthetic screenshots in `docs/qa/screenshots/phase-07-advanced-search/` |

Note: DB suites are reported separately from `npm test` because DB-backed tests are skipped unless `NEXORIUM_TEST_DATABASE_URL` and local PostgreSQL are provided. The 4 suites that require special DB flags (`business-events` and `notification-worker`) were run in dedicated disposable databases as above.

---

## 7. Evidence Artifacts & Screenshots

- Matrix + benchmark harness: `scripts/qa/phase07-college-search-verify.mjs` (synthetic datasets only; no secrets).
- UI evidence test: `tests/e2e/phase07-search-evidence.spec.ts`.
- Synthetic screenshots:
  - `docs/qa/screenshots/phase-07-advanced-search/public-colleges-desktop-1440.png`
  - `docs/qa/screenshots/phase-07-advanced-search/public-colleges-mobile-390.png`
  - `docs/qa/screenshots/phase-07-advanced-search/onboarding-search-desktop-1440.png`
  - `docs/qa/screenshots/phase-07-advanced-search/onboarding-search-mobile-390.png`

---

## 8. Restrictions Honored

- **Zero Supabase Cloud access**, **zero production DB modifications**, **zero real AISHE imports/publication**, **zero historical migration edits**, **zero secret disclosures**, **zero git add/commit/push**, **zero Vercel deployments**, **no Phase 08C started**.
- Real AISHE data publication remains blocked pending written DoHE permission; the empty directory + Path C flow works for launch.
