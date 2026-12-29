# Phase 06A — Cloud Migration Readiness & Production Deployment Preparation

**Date:** `2026-12-29`
**Branch:** `staging/nexorium-v1`
**Latest Commit:** `0136d58 feat: prepare Nexorium Ed Tech for staging deployment`
**Working Tree:** `115` modified/untracked files across Phases 05C-01 through 06A (no commits/pushes performed)

---

## 1. Separate Readiness Verdicts

| Area | Verdict | Rationale |
|---|---|---|
| **1. Database Migration Readiness** | **`READY`** | All 10 pending migrations (17–26) rehearsed cleanly on disposable PostgreSQL 17: **`334/334` column parity** vs fresh 26-migration install, 100% row/UUID preservation, certificate verification intact, audit immutability & cert `ON DELETE RESTRICT` active. |
| **2. Application Deployment Readiness** | **`READY WITH PRE-DEPLOY CHECKS`** | `typecheck`, `lint`, `build` (`68/68` static pages), `442` non-DB unit tests, `79` DB tests, and `63` Playwright tests all pass. Working tree must be reviewed & committed prior to Vercel deploy; production env vars must be verified. |
| **3. AISHE Publication Readiness** | **`BLOCKED`** | Written permission from the Department of Higher Education is required for `dashboard.aishe.gov.in` Excel exports (see [PHASE-05D-AISHE-LICENSING-AUDIT.md](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/docs/qa/PHASE-05D-AISHE-LICENSING-AUDIT.md)). Do **not** import real AISHE data into cloud. |
| **4. Remaining Technical Blockers** | **`NONE (for app + DB rollout)`** | Minor non-blocking notes: dev-mode-only hydration warning on `next dev` `/dashboard/onboarding` (not reproducible in prod build); stateless Supabase Storage signed URLs remain valid until 300s expiry after suspension. |

---

## 2. Ten Expected Pending Migrations (17–26, subject to live cloud check)

*Previously deployed cloud baseline: `16` migrations (`20261203000001`–`20261227000002`).*

| # | Migration | Purpose | Data Impact / Compat |
|---:|---|---|---|
| 17 | `20261227000003_phase03_institution_schema_upgrade.sql` | Add AISHE metadata columns & `institution_category` to `colleges` | Additive; backward compatible |
| 18 | `20261227000004_phase03b_student_standalone_compat.sql` | Allow nullable `university_name` for standalone institutions | Relaxed constraint; safe |
| 19 | `20261227000005_phase03c_colleges_column_acl.sql` | Column-level ACL protections on `colleges` | Security hardening; verify anon/auth reads |
| 20 | `20261227000006_phase04_aishe_import_history.sql` | Import audit history table (`aishe_import_runs`) | Additive; zero AISHE rows imported |
| 21 | `20261228000001_phase04b_account_integrity.sql` | `ON DELETE RESTRICT` for `audit_logs.actor_id` & `certificates` | Prevents silent cert deletion & audit FK conflict |
| 22 | `20261228000002_phase04c_session_revocation.sql` | `profiles.session_revoked_at` & revocation support | Additive; existing active sessions unaffected |
| 23 | `20261228000003_phase04c_per_session_revocation.sql` | Per-session revocation binding (`user_sessions`/token check) | Additive; preserves multi-device security |
| 24 | `20261228000004_phase04d_account_recovery.sql` | `account_deletion_requests` & `account_recovery_tokens` | Additive; 30-day recovery window |
| 25 | `20261228000005_phase04e_account_anonymization.sql` | `profiles.anonymized_at`, durable processing cols, masked `verify_certificate_public` | Existing certs continue returning real name until anonymized |
| 26 | `20261228000006_phase04e_active_account_rls.sql` | Restrict `profiles_update_own` & `student_profiles_update_own` to active non-anonymized accounts | Blocks direct PostgREST `PATCH` from suspended/anonymized JWTs |

---

## 3. Upgrade Rehearsal Evidence (`2026-12-29`)

Executed locally on disposable `public.ecr.aws/supabase/postgres:17.12.0.012` (`rehearse-phase06a.mjs`):
- Seeded legacy 16-migration DB: `2` profiles, `1` college, `1` student_profile, `1` course, `1` enrollment, `1` paid payment_order, `1` issued certificate, `1` audit_log.
- Applied migrations 17–26 sequentially: **Exit `0`**, zero errors.
- Preserved row counts: **`2,1,1,1,1,1`** (100% preserved, UUIDs unchanged).
- `verify_certificate_public('LEG-VER-1')`: **`Pre-Upgrade Student|issued`**.
- Schema parity vs fresh 26-migration install: **`334` vs `334` columns (`0` missing, `0` extra)**.
- `audit_logs` `DELETE` blocked: **`true`**; certificate owner `DELETE` restricted: **`true`**.

---

## 4. College Directory Fallback (Without AISHE Import)

- Empty/unpopulated `colleges` directory degrades cleanly to empty search state.
- Students can submit **Path C (College Not Listed)** requests (`POST /api/v1/colleges/requests`).
- `platform_admin` / `super_admin` can approve/reject atomically (`200/422` race-safe), immediately creating searchable active non-partner institutions (`is_partner = false`).
- Zero fake or unlicensed AISHE institutions are required for deployment.

---

## 5. Operations Documents Created

- [CLOUD-MIGRATION-RUNBOOK.md](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/docs/operations/CLOUD-MIGRATION-RUNBOOK.md)
- [DEPLOYMENT-ROLLBACK-PLAN.md](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/docs/operations/DEPLOYMENT-ROLLBACK-PLAN.md)
- [PRODUCTION-ENV-CHECKLIST.md](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/docs/operations/PRODUCTION-ENV-CHECKLIST.md)
