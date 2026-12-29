# P05C-04E — Account Deletion Approval, Anonymization & Data Preservation

**Date:** `2026-12-28`
**Branch:** `staging/nexorium-v1`
**Migrations:**
- [20261228000005_phase04e_account_anonymization.sql](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/supabase/migrations/20261228000005_phase04e_account_anonymization.sql) (migration 25)
- [20261228000006_phase04e_active_account_rls.sql](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/supabase/migrations/20261228000006_phase04e_active_account_rls.sql) (migration 26 — direct PostgREST `UPDATE` hardening)
**Verdict:** **`FULLY VERIFIED`** *(all 40 live full-stack test cases on disposable `Nexorium-Phase05E`, all 6 failure-injection email-reuse checks, `79/79` DB-backed tests on 26 migrations, `442/442` non-DB unit tests, `58/58` Playwright E2E tests, and production build pass)*

---

## 1. Executive Summary

Implements and live-verifies the admin approval, rejection, durable two-phase resumable anonymization, private Storage cleanup (`student-verification-docs` + `student-resumes`), post-completion email release, active-account PostgREST `UPDATE` RLS hardening, and privacy-safe public certificate verification backend—without permanently deleting historical certificates, payment records, or immutable audit logs.

```mermaid
flowchart TD
  A["Eligible request (now >= recovery_deadline)"] --> B["Admin approves (no self-approval, last super_admin protected)"]
  B --> C["Atomic processing lock (+5m stale-lock recovery)"]
  C --> D["Step 1: Delete ID proof & resumes from private Storage (mark storage_cleaned_at)"]
  D --> E["Step 2: Anonymize profiles, student_profiles & opportunity_applications (resume='REDACTED')"]
  E --> F["Step 3: lockAuthUser (random 32B password, ban 876000h, sanitized metadata; original email KEPT)"]
  F --> G["Step 4: Durable DB completion (status='approved_deleted', processing_status='completed')"]
  G --> H["Step 5: releaseAuthEmail to deleted+<uuid>@anonymized.invalid (mark email_released_at)"]
  D -.->|Error| I["processing_status='failed' (original email still locked in auth.users)"]
  E -.->|Error| I
  F -.->|Error| I
  G -.->|Error| I
  H -.->|Error| J["Durably completed, email_released_at=NULL (retry runs ONLY Step 5)"]
```

---

## 2. Environment Isolation Evidence (`Nexorium-Phase05E`)

| Property | Value |
|---|---|
| Project ID | `Nexorium-Phase05E` |
| Directory | `C:\Users\karti\Nexorium-Phase05E` (disposable, deleted after teardown) |
| Ports | App `127.0.0.1:3300`, API `127.0.0.1:56321`, Postgres `127.0.0.1:56322`, Mailpit `127.0.0.1:56324`, Shadow `56320` |
| Services started | `db`, `kong`, `auth`, `rest`, `storage`, `inbucket` (minimal set; Studio/Realtime/Edge/Analytics/Vector disabled) |
| Migration copy check | `25/25` SHA-256 checksum matches (`0` mismatches) + migration `26` applied during hardening |
| Existing stacks untouched | `Nexorium-Phase05B` (`55321/55322/55324`) and `Nexorium-QA` (`54321/54322/54324`) remained `Up 9 hours` untouched |
| Teardown | `supabase stop --no-backup` (`exit 0`), `node_modules` junction safely unlinked via `rmdir`, directory deleted (`REMOVED_DIR=True`) |

---

## 3. Confirmed Defects Found & Fixed During Live Verification

1. **Premature email reuse window (critical — Step 3 vs Step 4 ordering):**
   - Previously, `anonymizeAuthUser` changed `auth.users.email` *before* `markProcessingCompleted`. A crash after the Auth update but before durable DB completion would allow direct `auth.signUp({ email: originalEmail })`.
   - **Fix:** Split into two-phase Auth handling in [account-anonymization.repository.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/modules/account-lifecycle/repositories/account-anonymization.repository.ts) and [account-anonymization.service.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/modules/account-lifecycle/services/account-anonymization.service.ts): `lockAuthUser` locks password/ban/metadata in Step 3 *keeping the original email*, `markProcessingCompleted` commits durably in Step 4, and `releaseAuthEmail` + `markEmailReleased` run in Step 5 only after durable completion. If Step 5 fails, retries execute **only** Step 5.
2. **`opportunity_applications.resume_storage_path` `NOT NULL` constraint violation:**
   - Setting `resume_storage_path: null` failed against the real Postgres schema (`resume_storage_path text not null`) for any student with an internship/placement application.
   - **Fix:** Update `resume_storage_path` to `'REDACTED'` and skip `'REDACTED'` when gathering Storage paths to delete.
3. **Direct PostgREST `UPDATE` RLS gap on `profiles` and `student_profiles`:**
   - `profiles_update_own` and `student_profiles_update_own` checked only `auth.uid()` without checking `account_status`, `is_active`, or `anonymized_at`, allowing an unexpired JWT of a suspended/anonymized user to mutate its own row directly via PostgREST.
   - **Fix:** Added forward migration [20261228000006_phase04e_active_account_rls.sql](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/supabase/migrations/20261228000006_phase04e_active_account_rls.sql) restricting both `UPDATE` policies to active, non-anonymized accounts while preserving `profiles_select_own` so server auth guards can read `account_status`.
4. **Concurrency & lock resilience hardening:**
   - Added atomic status/processing guard on `markRequestRejected` so concurrent `approve` and `reject` cannot both succeed.
   - Added 5-minute stale processing lock recovery in `acquireProcessingLock`.

---

## 4. Live 40-Case Verification Matrix (`Nexorium-Phase05E`, `40/40 PASS`)

Executed via `verify-phase05e.mjs` against real `Nexorium-Phase05E` Next.js (`:3300`), GoTrue Auth, PostgREST, Storage, Mailpit, and PostgreSQL 17.

| # | Test Case | Expected | Actual | Result |
|---:|---|---|---|---|
| 01 | Admin authorization (list deletions) | `200` | `HTTP 200` | **PASS** |
| 02 | Unauthorized student access blocked | `403` | `HTTP 403` | **PASS** |
| 03 | Self-approval prevention | `403` | `HTTP 403` | **PASS** |
| 04 | Approval before 720h rejected | `409` | `HTTP 409` | **PASS** |
| 05 | Approval at exact deadline accepted | `200` | `HTTP 200` | **PASS** |
| 06 | Approval after deadline succeeds | `200` | `HTTP 200` | **PASS** |
| 07 | Rejection requires mandatory reason | `400` then `200` | `empty=400, valid=200` | **PASS** |
| 08 | Concurrent approval prevents duplicate processing | `200, 409` | `200,409` | **PASS** |
| 09 | Concurrent approve vs reject mutually exclusive | `200 + 409` | `approve=409, reject=200` | **PASS** |
| 10 | Duplicate processing returns idempotent completed | `200` | `HTTP 200, status=approved_deleted` | **PASS** |
| 11 | Stale processing lock recovery (>5m old) | `200` | `HTTP 200` | **PASS** |
| 12 | Storage cleanup removes ID proof and resumes | `0` objects | `idDocs=0, resumes=0` | **PASS** |
| 13 | Failure before/after Storage cleanup blocks email reuse | `blocked=true` | `f1=true, f2=true` | **PASS** |
| 14 | Failure after DB anonymization blocks email reuse | `blocked=true` | `blocked=true, authUsers=1` | **PASS** |
| 15 | Failure after Auth lock (before `auth_anonymized_at`) blocks reuse | `blocked=true` | `blocked=true` | **PASS** |
| 16 | Failure before final completion blocks email reuse | `blocked=true` | `blocked=true` | **PASS** |
| 17 | Retry recovers incomplete request and releases email | `200 & released` | `HTTP 200, released=true` | **PASS** |
| 18 | Original email reuse blocked before completion | `blocked=true` | `blocked=true` | **PASS** |
| 19 | Original email reusable after durable completion | new user created | `created=true, err=none` | **PASS** |
| 20 | New account receives distinct UUID, zero history | `sameId=false, certs=0` | `sameId=false, certs=0` | **PASS** |
| 21 | Old account credentials rejected after anonymization | error | `err=Invalid login credentials` | **PASS** |
| 22 | Recovery request cannot restore finalized account | enumeration-safe `200` | `HTTP 200` | **PASS** |
| 23 | Pre-anonymization session rejected | `401/403` | `HTTP 401` | **PASS** |
| 24 | Auth `user_metadata` sanitized | `Deleted User` | `full_name=Deleted User` | **PASS** |
| 25 | Connected identities inspected (`auth.identities`) | recorded | `identities=1, retainsOriginalEmail=false` | **PASS** |
| 26 | Personal profile sanitized | `Deleted User`, inactive, null phone/mobile | `name=Deleted User, active=false, mobile=null` | **PASS** |
| 27 | Academic info sanitized; multiple `REDACTED` rows coexist | `REDACTED`, no conflict | `roll=REDACTED, redactedCount=15` | **PASS** |
| 28 | Verification document cleanup verified | `0` objects | `idDocs=0` | **PASS** |
| 29 | Resume cleanup verified | `0` objects | `resumes=0` | **PASS** |
| 30 | Active certificate verifiable with masked student name | `Deleted Account`, `issued` | `name=Deleted Account, status=issued` | **PASS** |
| 31 | Revoked certificate preserved with masked student name | `Deleted Account`, `revoked` | `name=Deleted Account, status=revoked` | **PASS** |
| 32 | Payment order preserved after anonymization | `paid / 49900` | `status=paid, amt=49900` | **PASS** |
| 33 | Audit logs remain append-only and immutable | update & delete blocked | `updateBlocked=true, deleteBlocked=true` | **PASS** |
| 34 | Notification privacy preserved | `0` leaks | `leaks=0` | **PASS** |
| 35 | Direct PostgREST blocks updates & exposes only sanitized own row | `0` mutated rows, sanitized read | `sanitizedRead=true, profMutBlocked=true, stuMutBlocked=true` | **PASS** |
| 36 | Direct private Storage blocks anonymized user | `>=400` | `HTTP 400` | **PASS** |
| 37 | Platform admin cannot approve `super_admin` deletion | `403` | `HTTP 403` | **PASS** |
| 38 | Inactive/suspended `super_admin` cannot bypass last-admin guard | `401/403/422` | `HTTP 403` | **PASS** |
| 39 | Completed request replay is idempotent no-op | `200` | `HTTP 200` | **PASS** |
| 40 | Recovery attempt after finalization rejected | `>=400` | `HTTP 400` | **PASS** |

---

## 5. Fresh Full Regression Results (`2026-12-28`, after all fixes)

| Check | Result |
|---|---|
| `npm run typecheck` | **Exit 0** |
| `npm run lint` | **Exit 0** |
| `npm run fixtures:hls:verify` | **Exit 0** |
| `npm test` | **Exit 0** — **`69 passed \| 13 skipped (82)`** files, **`442 passed \| 79 skipped (521)`** unique tests (includes new Step 5 email-release-only retry unit test in [account-anonymization.service.test.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/modules/account-lifecycle/__tests__/account-anonymization.service.test.ts)) |
| `npm run build` | **Exit 0** — **`68/68`** static pages |
| `npm run test:e2e -- --workers=2` | **Exit 0** — **`58 passed (1.9m)`** |
| Disposable PostgreSQL 17 DB suites (`26/26` migrations per DB, `0` skipped) | **`79 / 79 PASS`** (`Group A 54/54` in `45.1s`, `Group B 5/5` in `7.5s`, `Group C 20/20` in `19.4s`) |

---

## 6. Remaining Limitations & Scope

- Internal UUIDs in `profiles`, `certificates`, `payment_orders`, and `audit_logs` remain pseudonymized (not erased) to preserve referential integrity, certificate verification, financial records, and immutable audit history.
- Final legal retention windows for `audit_logs.ip_address` / `user_agent` and `community_posts` authorship remain open business decisions.
- Full styled admin/student lifecycle UI belongs to **`P05C-04F`** (not started).
- Zero Supabase Cloud or `Nexorium-QA` access, zero `Nexorium-Phase05B` modifications, zero global Docker pruning, zero historical migration edits, and zero commits, pushes, or deployments.
