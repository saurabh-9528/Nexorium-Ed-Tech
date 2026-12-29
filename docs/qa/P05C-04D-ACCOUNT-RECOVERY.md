# P05C-04D — Account Deactivation, Deletion Request & 30-Day Account Recovery System

**Date:** `2026-12-28`
**Branch:** `staging/nexorium-v1`
**Migration:** [20261228000004_phase04d_account_recovery.sql](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/supabase/migrations/20261228000004_phase04d_account_recovery.sql)
**Verdict:** **`IMPLEMENTED AND VERIFIED` (Final Closure Complete)**

---

## 1. Executive Summary

This phase implements the backend lifecycle management, voluntary account deactivation, deletion request persistence, exact `30 × 24h` UTC recovery window, and single-use SHA-256 recovery token flow—without permanent deletion or anonymization (deferred to `P05C-04E`) and without full lifecycle UI (deferred to `P05C-04F`).

- **Administrative suspension (`profiles.account_status = 'suspended'`)** remains strictly independent from **voluntary user deactivation (`profiles.deactivated_at IS NOT NULL`)**. Self-service recovery can **never** bypass an administrative suspension.
- Reuses `P05C-04C`'s per-session revocation (`session_revoked_at` + `auth.sessions.created_at` + `ban_duration: "876000h"`). All pre-deactivation sessions stay permanently invalid after recovery and require a fresh login.

```mermaid
stateDiagram-v2
  [*] --> Active
  Active --> Suspended : Admin suspends (account_status='suspended')
  Suspended --> Active : Admin reactivates (fresh login required)
  Active --> PendingRecovery : User requests deletion (30*24h UTC deadline)
  PendingRecovery --> Recovered : Valid SHA-256 token < deadline (fresh login required)
  Recovered --> Active : Fresh login
  PendingRecovery --> AwaitingAdminReview : now() >= recovery_deadline
  PendingRecovery --> Suspended : Admin suspends (blocks self-recovery)
  AwaitingAdminReview --> ApprovedDeleted : P05C-04E (future)
```

---

## 2. Database Schema & Migration (`20261228000004`)

Applied cleanly to `Nexorium-Phase05B` and verified on fresh 24-migration disposable PostgreSQL 17 databases:
- **`public.profiles.deactivated_at timestamptz`** — nullable, independent from `account_status` / `trg_profiles_sync_is_active`.
- **`public.account_deletion_requests`** — `id`, `user_id` (`ON DELETE RESTRICT`), `status` (`CHECK`), `requested_at`, `recovery_deadline` (`CHECK > requested_at`), `cancelled_at`, `recovered_at`, `request_reason`, `lifecycle_version`, `created_at`, `updated_at`.
  - Partial unique index `uq_active_deletion_request_per_user` guarantees at most **one** active (`pending_recovery` / `awaiting_admin_review`) request per user.
- **`public.account_recovery_tokens`** — `id`, `request_id` (`ON DELETE CASCADE`), `user_id` (`ON DELETE RESTRICT`), `token_hash` (`UNIQUE`, **SHA-256 only** — zero plaintext tokens), `expires_at` (`30m` TTL capped at `recovery_deadline`), `consumed_at`.
- RLS enabled on both tables; `REVOKE ALL FROM PUBLIC, anon, authenticated`; `GRANT ... TO service_role` only.

---

## 3. Files Created & Modified

- **Migration:** [20261228000004_phase04d_account_recovery.sql](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/supabase/migrations/20261228000004_phase04d_account_recovery.sql)
- **Module (`src/modules/account-lifecycle/`):**
  - [account-lifecycle.types.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/modules/account-lifecycle/types/account-lifecycle.types.ts)
  - [account-lifecycle.schema.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/modules/account-lifecycle/schemas/account-lifecycle.schema.ts)
  - [account-lifecycle.repository.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/modules/account-lifecycle/repositories/account-lifecycle.repository.ts)
  - [account-lifecycle.service.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/modules/account-lifecycle/services/account-lifecycle.service.ts)
- **API Routes:**
  - `POST` [request/route.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/app/api/v1/account/deletion/request/route.ts) — authenticated owner request (`201`)
  - `GET` [status/route.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/app/api/v1/account/deletion/status/route.ts) — active request DTO (`200`)
  - `POST` [recovery-request/route.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/app/api/v1/account/deletion/recovery-request/route.ts) — enumeration-safe recovery token issuance (`200`)
  - `POST` [recover/route.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/app/api/v1/account/deletion/recover/route.ts) — atomic single-use token restoration (`200`, `requiresFreshLogin: true`)
- **Auth Guard Updates:** [auth.types.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/modules/auth/types/auth.types.ts), [auth.repository.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/modules/auth/repositories/auth.repository.ts), [auth-guard.service.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/modules/auth/services/auth-guard.service.ts) — blocks deactivated profiles with `403 FORBIDDEN`.
- **Permanent Tests:**
  - [account-lifecycle.service.test.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/modules/account-lifecycle/__tests__/account-lifecycle.service.test.ts) (`8` unit tests)
  - [account-lifecycle.db.test.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/modules/account-lifecycle/__tests__/account-lifecycle.db.test.ts) (`1` PG integration test verifying `23505`, `23514`, `23503`, and RLS)

---

## 4. Complete Fresh Regression Results (`2026-12-28`)

### Disposable PostgreSQL 17 DB-Backed Vitest Suites (24/24 Migrations Applied)
| Group | Database | Tests | Duration | Result |
|---|---|---:|---:|---|
| **Group A** (8 existing + `p05c04b` + `account-lifecycle`) | `nexorium_ci_test` | **`53 / 53`** | `44.62s` | **PASS (0 skipped)** |
| **Group B** (`business-events.db.test.ts`) | `nexorium_events_test` | **`5 / 5`** | `7.12s` | **PASS (0 skipped)** |
| **Group C** (`notification-worker.db.test.ts`) | `nexorium_worker_test` | **`20 / 20`** | `22.67s` | **PASS (0 skipped)** |
| **Total DB-Backed Tests** | **3 isolated DBs** | **`78 / 78`** | — | **100% PASS (0 skipped)** |

### Repository Checks
- `npm run typecheck`: **Exit 0**
- `npm run lint`: **Exit 0**
- `npm run fixtures:hls:verify`: **Exit 0**
- `npm test`: **Exit 0** — **`68 passed | 12 skipped (80)`** test files, **`433 passed | 78 skipped (511)`** unique tests (`+8` unit + `+1` DB)
- `npm run build`: **Exit 0** — **`66/66`** static pages (all 4 new `/api/v1/account/deletion/*` routes registered)
- `npm run test:e2e -- --workers=2`: **Exit 0** — **`58 passed (1.5m)`**

---

## 5. Live Multi-Device Verification (`Nexorium-Phase05B`, `2026-12-28T17:52Z`)

Synced all 11 `P05C-04D` source files into `C:\Users\karti\Nexorium-Phase05B\app` and executed `verify-p05c04d-live.mjs` with Playwright Chromium + real local Supabase Auth + PostgreSQL + PostgREST (no plaintext tokens, passwords, or cookies logged):

| Check | Expected | Actual |
|---|---:|---:|
| Anonymous `POST /api/v1/account/deletion/request` & `GET /status` | `401` / `401` | **`401` / `401`** |
| Direct PostgREST `anon` access to `account_deletion_requests` & `account_recovery_tokens` | `401` / `401` | **`401` / `401`** |
| Device A & Device B login | `200` / `200` | **`200` / `200`** |
| Invalid deletion request (`confirm: false` / wrong email) | `400` / `400` | **`400` / `400`** |
| Valid deletion request (`POST /api/v1/account/deletion/request`) | `201` (`pending_recovery`) | **`201` (`pending_recovery`)** |
| Exact `720h` (`30 × 24h`) UTC recovery deadline | `true` | **`true`** |
| Device A & B `/api/v1/auth/me` while deactivated | `401` / `401` | **`401` / `401`** |
| Device A academics update & doc upload while deactivated | `401` / `401` | **`401` / `401`** |
| Fresh login attempt while deactivated | `401` | **`401`** |
| Recovery request (known deactivated email vs unknown email) | `200` / `200` identical msg | **`200` / `200` (`true`)** |
| Invalid recovery token | `400` | **`400`** |
| Expired recovery token | `400` | **`400`** |
| Valid recovery token | `200` (`requiresFreshLogin: true`) | **`200` (`true`)** |
| Reused recovery token (replay) | `400` | **`400`** |
| Device C fresh login after recovery & `/api/v1/auth/me` | `200` / `200` | **`200` / `200`** |
| **Device A & B old sessions AFTER Device C logged in** | `401` / `401` | **`401` / `401`** |
| Recovery blocked when admin suspends during pending deletion | `403` | **`403`** |
| Audit actions recorded | `requested`, `recovered` | **`["account.deletion.recovered", "account.deletion.requested"]`** |
| Profile preserved (no permanent delete; `deactivated_at: null`, `session_revoked_at` preserved) | `true` | **`true`** |

## 6. Final Closure Verification (Real Mailpit Email Click-Through, Concurrency & Rate Limits)

Implemented actual recovery email dispatch in [account-lifecycle.service.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/modules/account-lifecycle/services/account-lifecycle.service.ts) (uses local Mailpit HTTP Send API `POST /api/v1/send` when `LOCAL_MAILPIT_HTTP_URL` is configured on loopback, and `ResendEmailProvider` in production) and minimal landing page [page.tsx](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/app/(auth)/recover-account/page.tsx) + [RecoverAccountCard.tsx](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/modules/account-lifecycle/components/RecoverAccountCard.tsx) (`noIndex: true`, explicit user click prevents email-scanner token consumption).

| Final Closure Check | Expected | Actual |
|---|---|---:|
| Deletion request → `recovery-request` → real Mailpit email delivery | Delivered | **`true`** (`http://127.0.0.1:3200/recover-account`) |
| Playwright visits `/recover-account?token=...` & clicks **Restore account** | `200` + confirmation | **`200`** (`browserRestoreSuccessVisible: true`) |
| Fresh login after email click-through & `/api/v1/auth/me` | `200` / `200` | **`200` / `200`** |
| Pre-deactivation Device A session after click-through recovery | `401` | **`401`** (permanently invalid) |
| Concurrent deletion requests (2 simultaneous) | `[201, 409]` | **`[201, 409]`** |
| Concurrent recovery token consumption (2 simultaneous) | `[200, 400]` | **`[200, 400]`** |
| Recovery request rate limiting (6 consecutive) | Includes `429` | **`[200, 200, 200, 200, 200, 429]`** |

*(Fixed nested `<button>` inside `<a>` discovered during closure click-through by using semantic `<Link className={buttonVariants(...)}>`.)*

### Fresh Build & Checks After Closure Changes
- `npm run typecheck`: **Exit 0**
- `npm run lint`: **Exit 0**
- `npm test`: **Exit 0** — **`68 passed | 12 skipped (80)`** files, **`433 passed | 78 skipped (511)`** unique tests
- `npm run build`: **Exit 0** — **`67/67`** static pages (`ƒ /recover-account` registered)

## 7. Remaining Scope & `P05C-04E` Prerequisites

- Permanent deletion approval execution, PII anonymization, Storage document purge, email release, and privacy-safe `verify_certificate_public` anonymization are scoped exclusively for **`P05C-04E`**.
- Full styled lifecycle UI design remains deferred to `P05C-04F`.
- Zero Supabase Cloud/`Nexorium-QA` access, zero DB resets, zero commits/pushes, and zero historical migration edits.
- Synthetic test accounts retained safely due to append-only `audit_logs`: `p05c04d.stu.*`, `p05c04d.susp.*`, `p05c04d.adm.*`, `p05c04d.email.*`, `p05c04d.conc.*@example.test`.
