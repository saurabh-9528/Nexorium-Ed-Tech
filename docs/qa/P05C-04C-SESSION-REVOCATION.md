# P05C-04C — Account Suspension, Per-Session Revocation & Reactivation Security

**Date:** `2026-12-28`
**Hardened 3-Device Verification:** `2026-12-28T17:36:39Z` (isolated `Nexorium-Phase05B`)
**Branch:** `staging/nexorium-v1`
**Migrations:**
- [20261228000002_phase04c_session_revocation.sql](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/supabase/migrations/20261228000002_phase04c_session_revocation.sql)
- [20261228000003_phase04c_per_session_revocation.sql](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/supabase/migrations/20261228000003_phase04c_per_session_revocation.sql)
**Verdict:** **`FIXED AND VERIFIED`**

---

## 1. Executive Summary & Per-Session Hardening Discovery

During defensive review of `P05C-04C`, we caught a subtle defect in the initial implementation:
- `user.last_sign_in_at` is **user-wide** (not per-session). If Device C logged in fresh after reactivation, `auth.users.last_sign_in_at` advanced past `session_revoked_at`, allowing pre-suspension sessions on Device A and Device B to pass `isSessionRevoked`.

**Minimal Per-Session Fix Implemented:**
1. Added migration [20261228000003_phase04c_per_session_revocation.sql](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/supabase/migrations/20261228000003_phase04c_per_session_revocation.sql) defining `public.get_auth_session_created_at(p_session_id uuid, p_user_id uuid)`:
   - Strictly `SECURITY DEFINER`, read-only (`SELECT s.created_at FROM auth.sessions`), `REVOKE ALL FROM PUBLIC, anon, authenticated`, `GRANT EXECUTE TO service_role` only.
   - Safe on minimal CI Postgres DBs without `auth.sessions` (returns `NULL` via `to_regclass('auth.sessions')`).
2. Updated [auth-guard.service.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/modules/auth/services/auth-guard.service.ts) to validate the user via `supabase.auth.getUser()` first, extract the individual `session_id` UUID claim via `extractSessionIdFromJwt`, and compare **that specific session's** immutable `auth.sessions.created_at` against `public.profiles.session_revoked_at`.
3. Missing/malformed `session_id` or missing `auth.sessions` row fails closed (`401 UNAUTHORIZED`).

---

## 2. Three-Device Live Browser Verification (`Nexorium-Phase05B`)

Executed with Playwright Chromium across 3 independent browser contexts (Device A, Device B, Device C) + Admin context:

| Step | Check | Result |
|---|---|---|
| 1 | Device A login & `/api/v1/auth/me` before suspension | **`200` / `200`** |
| 2 | Device B login & `/api/v1/auth/me` before suspension | **`200` / `200`** |
| 3 | Student unauthorized status change | **`403`** |
| 4 | Admin login & suspend student | **`200`** (`accountStatus: "suspended"`, `sessionRevokedAt: "2026-12-28T17:36:39.092+00:00"`) |
| 5 | Device A & Device B `/api/v1/auth/me` while suspended | **`401` / `401`** |
| 6 | Device A academic update & doc upload while suspended | **`401` / `401`** |
| 7 | Fresh login attempt while suspended | **`401`** |
| 8 | Duplicate suspension idempotency | **`true`** (`sessionRevokedAt` unchanged) |
| 9 | Admin reactivates student | **`200`** (`accountStatus: "active"`, `sessionRevokedAt` preserved) |
| 10 | **Device C fresh login after reactivation & `/api/v1/auth/me`** | **`200` / `200`** |
| 11 | **Device A `/api/v1/auth/me` AFTER Device C logged in** | **`401` (permanently revoked)** |
| 12 | **Device B `/api/v1/auth/me` AFTER Device C logged in** | **`401` (permanently revoked)** |
| 13 | Direct `anon` RPC call to `get_auth_session_created_at` | **`401` (denied)** |
| 14 | Logout after reactivation | **`200`** |
| 15 | Audit logs recorded | **`2`** (`authBanApplied: true, revocationStatus: "succeeded"`, `authBanCleared: true`) |

---

## 3. Test Discovery Verification (`users.service.test.ts`)

- Confirmed via `npx vitest list src/modules/users/__tests__/users.service.test.ts` that all **6 tests** are discovered normally by `npm test` (`vitest.config.mts` includes `src/**/*.test.ts`).
- Earlier confusion (`422` → `425`) occurred because writing `src/modules/users/__tests__/users.service.test.ts` replaced an existing 4-test file with 6 tests (`+2`), plus `+1` new test in `auth-guard.service.test.ts` = **`425` unique non-DB tests** (zero double-counting).

---

## 4. Complete Fresh Regression Results (`2026-12-28`)

### Disposable PostgreSQL 17 DB-Backed Vitest Suites (23/23 Migrations Applied)
| Group | Database | Tests | Duration | Result |
|---|---|---:|---:|---|
| **Group A** (8 existing + `p05c04b-account-integrity`) | `nexorium_ci_test` | **`52 / 52`** | `47.95s` | **PASS (0 skipped)** |
| **Group B** (`business-events.db.test.ts`) | `nexorium_events_test` | **`5 / 5`** | `7.04s` | **PASS (0 skipped)** |
| **Group C** (`notification-worker.db.test.ts`) | `nexorium_worker_test` | **`20 / 20`** | `18.44s` | **PASS (0 skipped)** |
| **Total DB-Backed Tests** | **3 isolated DBs** | **`77 / 77`** | — | **100% PASS (0 skipped)** |

### Repository Checks
- `npm run typecheck`: **Exit 0**
- `npm run lint`: **Exit 0**
- `npm test`: **Exit 0** — **`67 passed | 11 skipped (78)`** test files, **`425 passed | 77 skipped (502)`** unique tests *(zero double-counting)*
- `npm run build`: **Exit 0** — **`62/62`** static pages, `ƒ Proxy (Middleware)`
- `npm run test:e2e -- --workers=2`: **Exit 0** — **`58 passed (1.4m)`**

---

## 5. Remaining Limitations & Scope

- Direct Supabase client calls using an unexpired access JWT outside Next.js API routes expire naturally with `jwt_expiry` (`3600s` default); refresh tokens are immediately blocked by the Auth ban.
- All Next.js API routes and server-side protected flows enforce **both** account status (`account_status` / `is_active`) and **per-session** `session_revoked_at` vs `auth.sessions.created_at`.
- No Supabase Cloud/`Nexorium-QA` access, no DB resets, no historical migrations edited, no commits/pushes, and `P05C-04D` not started.
