# Phase 03B — Standalone Institution Compatibility & Schema Regression Verification

**Date:** 2026-12-27
**Branch:** `staging/nexorium-v1`
**HEAD Baseline:** `0136d58ec3fb8263758d23217e8c006f5bf60ab7`
**Migration Added:** `supabase/migrations/20261227000004_phase03b_student_standalone_compat.sql`
**Scope:** End-to-end compatibility fix for standalone institutions (`university_name = NULL`) through student onboarding, validation, service, repository, and PostgreSQL schema. **Zero AISHE data imported.** Zero Supabase Cloud writes.

---

## 1. Confirmed Compatibility Gaps & Root Causes

While Phase 03 made `public.colleges.university_name` nullable, four downstream layers still rejected or mishandled `null`:
1. **`public.student_profiles.university_name` (`NOT NULL`)**: PostgreSQL rejected saving a student profile at a standalone institution with `university_name = NULL`.
2. **`studentAcademicsSchema` (`students.schema.ts`)**: Required `universityName: z.string().trim().min(2)` unconditionally for all categories.
3. **`saveStudentAcademics` (`students.service.ts`)**: Did not validate/derive `universityName` from the trusted database `college.institutionCategory` record (allowing stale client values for standalone institutions, or missing explicit rejection for ordinary affiliated colleges lacking a university).
4. **`StudentProfileDTO`, `UpsertStudentProfileParams`, and `StudentOnboardingWizard.tsx`**: Typed `universityName` as non-null `string` and always sent raw input state (potentially stale or `""`) instead of `null` for standalone institutions.

---

## 2. Files Modified / Created

| File | Change |
|---|---|
| `supabase/migrations/20261227000004_phase03b_student_standalone_compat.sql` | **New** — drops `NOT NULL` on `student_profiles.university_name`; adds `chk_student_profiles_university_name_non_empty` |
| `src/modules/students/types/students.types.ts` | `StudentProfileDTO.universityName: string \| null` |
| `src/modules/students/schemas/students.schema.ts` | Accepts `null`/blank/omitted at syntax layer; normalizes blank to `null`; keeps `universityName` required for `unlisted_college` |
| `src/modules/students/repositories/students.repository.ts` | Nullable `universityName` in `mapStudentProfileRow` and `UpsertStudentProfileParams` |
| `src/modules/students/services/students.service.ts` | Authoritative server-side check using trusted DB `college.institutionCategory` |
| `src/modules/students/components/StudentOnboardingWizard.tsx` | Sends `null` for standalone selections; trims blank to `null` |
| `src/modules/students/__tests__/standalone-compatibility.test.ts` | **New** — 4 focused regression tests |
| `docs/qa/PHASE-03B-INSTITUTION-COMPATIBILITY.md` | **New** — this report |

---

## 3. Category-Wise Verification Matrix

| Scenario | Layer(s) | Result |
|---|---|---|
| Standalone institution (`university_name = NULL`) | Schema, Service, PG 16 | **PASS** (`<NULL>\|pending_review`) |
| Standalone with stale client `universityName` | Service | **PASS** (overridden with DB `college.universityName ?? null`) |
| Whitespace-only `student_profiles.university_name` | PG 16 | **PASS** (`BLANK_UNI_REJECTED=True`) |
| Affiliated `college` missing `universityName` in both req & DB | Service | **PASS** (throws `VALIDATION_ERROR`) |
| Affiliated `college` omitting req `universityName` with DB value | Service | **PASS** (falls back to trusted DB value) |
| Path C `unlisted_college` missing `universityName` | Schema & Service | **PASS** (rejected) |
| Partner / non-partner verification rules | Service + DB suites | **PASS** (unchanged; non-partner always `pending_review`) |
| Existing 17 migrations + Phase 03B migration (18 total) | PG 16 | **PASS** (all 3 CI DBs) |
| Public API metadata exclusion | Unit test (`PUBLIC_COLLEGE_COLUMNS`) | **PASS** |

---

## 4. Regression Test Results

- `npm run typecheck` (pre- & post-build): **Exit 0**
- `npm run lint`: **Exit 0**
- `npm test`: **65 passed | 10 skipped (75 files), 403 passed | 74 skipped (477 tests)** (`14.57s`, +4 new Phase 03B tests)
- `npm run build`: **Exit 0**, **62/62 static pages**, `ƒ Proxy (Middleware)`, 0 warnings
- Disposable PG `16.16` (18 migrations): **74/74 DB tests PASS** (Group A: 49/49, Group B: 20/20, Group C: 5/5) + `STANDALONE_PROFILE_PERSISTED=<NULL>|pending_review` + `BLANK_UNI_REJECTED=True`
- `npm run test:e2e -- --workers=2`: **57/57 PASSED** (`1.1m`, HLS fixtures reused in `367ms`)

---

## 5. Security, RLS & Remaining Risks

- All 26/26 public tables remain RLS-enabled with all 60 policies intact.
- **Residual note (documented honestly):** Direct Supabase REST (`anon`/`authenticated`) column-level `SELECT` grants on `public.colleges` are NOT restricted at the Postgres column-grant level — `PUBLIC_COLLEGE_COLUMNS` protects the Next.js API layer, and Supabase Cloud REST access control should be reviewed with a dedicated column-level grant or view if direct PostgREST access is ever exposed publicly.
- Unreviewed imported records default to `is_partner = false`, `is_manually_curated = false`, `allowed_email_domains = '{}'`.

## 6. Phase 04 Readiness Verdict

**`READY FOR PHASE 04 (IDEMPOTENT AISHE IMPORTER)`**
