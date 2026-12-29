# DEFECT-P05C-01 — Password Reset Callback Origin Mismatch

**Fresh Live Verification:** `2026-12-28T09:56:52.909Z` – `2026-12-28T09:58:31.559Z`
**Branch:** `staging/nexorium-v1`
**Environment:** Isolated **`Nexorium-Phase05B`** (`http://127.0.0.1:55321`, DB `127.0.0.1:55322`, Mailpit `127.0.0.1:55324`) + isolated app snapshot at `C:\Users\karti\Nexorium-Phase05B\app` (`http://127.0.0.1:3200`, `--webpack`)
**Severity:** Medium (broken password recovery and confirmation landing when local hostnames differ between `127.0.0.1` and `localhost`)
**Verdict:** **`FIXED AND VERIFIED`**

---

## 1. Executive Summary & Confirmed Root Cause

`src/app/(auth)/auth/callback/route.ts` previously constructed redirect destinations from `new URL(request.url).origin`. On Windows/Next.js dev bound to `127.0.0.1:3200`, `request.url` can resolve to `http://localhost:3200`. Because cookies set during `exchangeCodeForSession(code)` are host-scoped to `127.0.0.1`, redirecting to `http://localhost:3200` caused:
1. **Password recovery failure:** browser arrived at `http://localhost:3200/reset-password` without the `127.0.0.1` recovery session cookie → `POST /api/v1/auth/update-password` failed (`401`), leaving the old password active.
2. **Email confirmation redirect mismatch:** browser arrived at `http://localhost:3200/dashboard` without the `127.0.0.1` session cookie → Proxy redirected to `http://localhost:3200/login`.

Additionally, the isolated `Nexorium-Phase05B/supabase/config.jsonc.phase05c.backup` had `"additional_redirect_urls": ["https://127.0.0.1:3200"]` (HTTPS instead of HTTP callback URLs), and `route.ts` used a weaker ad-hoc `getSafeRedirectPath` helper instead of reusing `src/modules/auth/lib/safe-redirect.ts`.

---

## 2. Minimal Fix Verified

- **[callback-redirect.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/modules/auth/lib/callback-redirect.ts):**
  - `resolveTrustedCallbackOrigin(configuredAppUrl, requestUrl)` — prefers the trusted `NEXT_PUBLIC_APP_URL` origin (supporting `127.0.0.1`, `localhost`, and Vercel HTTPS independently without trusting arbitrary `Host` headers).
  - `resolveCallbackNextPath(rawNext, fallback)` — explicitly allows `/reset-password` for password recovery while reusing `resolveSafeRedirectPath` for open-redirect protection (rejecting `//...`, schemes, backslashes, control chars, and auth loop routes).
  - `buildCallbackRedirectUrl(...)` / `buildCallbackErrorRedirectUrl(...)`.
- **[route.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/app/(auth)/auth/callback/route.ts):** Delegates origin resolution and destination validation to `callback-redirect.ts`.
- **[callback-redirect.test.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/modules/auth/__tests__/callback-redirect.test.ts):** 5 unit regression tests.
- **`C:\Users\karti\Nexorium-Phase05B\supabase\config.jsonc`:** Confirmed running GoTrue container has:
  - `GOTRUE_SITE_URL=http://127.0.0.1:3200`
  - `GOTRUE_URI_ALLOW_LIST=http://127.0.0.1:3200/auth/callback?next=/dashboard,http://127.0.0.1:3200/auth/callback?next=/reset-password`
  - `GOTRUE_MAILER_AUTOCONFIRM=false`
- **Isolated snapshot synced:** SHA-256 hashes matched for `route.ts` (`4D1277BC...`) and `callback-redirect.ts` (`DA7A59E7...`) between working tree and `C:\Users\karti\Nexorium-Phase05B\app`.

No production URLs hardcoded; PKCE, email confirmation, BUG-005 cookie propagation, and Proxy rules preserved unchanged.

---

## 3. Container Health Checks (`Nexorium-Phase05B`)

All containers verified healthy before testing:
- `supabase_db_Nexorium-Phase05B` (`127.0.0.1:55322`): **healthy**
- `supabase_kong_Nexorium-Phase05B` (`127.0.0.1:55321`): **healthy**
- `supabase_auth_Nexorium-Phase05B`: **healthy**
- `supabase_inbucket_Nexorium-Phase05B` (`127.0.0.1:55324`): **healthy**
- `supabase_storage_Nexorium-Phase05B`: **healthy**
- `supabase_rest_Nexorium-Phase05B`: **up**

---

## 4. Fresh 20-Point Live Browser Verification Matrix

Executed with real Playwright Chromium, local Supabase Auth (`127.0.0.1:55321`), and Mailpit (`127.0.0.1:55324`). Zero passwords, cookies, tokens, codes, or full email links logged.

| # | Check | Result | Sanitized Evidence |
|---:|---|---|---|
| 01 | New student registration | **PASS** | `POST /api/v1/auth/register` → **`201`** (`requiresEmailVerification: true`), landed on `http://127.0.0.1:3200/verify-email` |
| 02 | Confirmation email delivery | **PASS** | Captured in Mailpit (`127.0.0.1:55324`) |
| 03 | Confirmation link completion | **PASS** | `http://127.0.0.1:55321/auth/v1/verify` (`303`) → `http://127.0.0.1:3200/auth/callback?next=%2Fdashboard` (`307`) |
| 04 | Intended dashboard navigation | **PASS** | Landed on `http://127.0.0.1:3200/dashboard`; `GET /api/v1/auth/me` → **`200`** |
| 05 | Login | **PASS** | `POST /api/v1/auth/login` → **`200`**, landed on `http://127.0.0.1:3200/dashboard` |
| 06 | Forgot password submission | **PASS** | `POST /api/v1/auth/recover` → **`200`** (Runs 1–3) |
| 07 | Recovery email delivery | **PASS** | Captured in Mailpit (`127.0.0.1:55324`) (Runs 1–3) |
| 08 | Recovery callback on configured origin | **PASS** | `http://127.0.0.1:55321/auth/v1/verify` (`303`) → `http://127.0.0.1:3200/auth/callback?next=%2Freset-password` (`307`) → `http://127.0.0.1:3200/reset-password` |
| 09 | Successful PKCE exchange | **PASS** | Valid recovery session established on `http://127.0.0.1:3200` (Runs 1–3) |
| 10 | Recovery session availability | **PASS** | `GET /api/v1/auth/me` on `/reset-password` → **`200`** (Runs 1–3) |
| 11 | Successful password update | **PASS** | `POST /api/v1/auth/update-password` → **`200`** (Runs 1–3) |
| 12 | Previous password rejected | **PASS** | Fresh Chromium context `POST /api/v1/auth/login` → **`401`** (Runs 1–3) |
| 13 | New password accepted | **PASS** | Fresh Chromium context `POST /api/v1/auth/login` → **`200`**, reached `http://127.0.0.1:3200/dashboard` (Runs 1–3) |
| 14 | Used recovery link rejected | **PASS** | Fresh Chromium context redirected to `http://127.0.0.1:3200/login?error=auth_callback_failed`; `GET /api/v1/auth/me` → **`401`** (Runs 1–3) |
| 15 | Session persistence after refresh | **PASS** | Reload stayed on `http://127.0.0.1:3200/dashboard`; `GET /api/v1/auth/me` → **`200`** |
| 16 | Logout | **PASS** | `POST /api/v1/auth/logout` → **`200`** |
| 17 | Protected dashboard redirect | **PASS** | `GET /dashboard` redirected to `http://127.0.0.1:3200/login?next=%2Fdashboard` (`200`) |
| 18 | No unexpected `localhost`/`127.0.0.1` switching | **PASS** | `observedAppOrigins: ["http://127.0.0.1:3200"]`, `unexpectedLocalhostSeen: false` |
| 19 | Invalid callback error handling | **PASS** | `GET /auth/callback?code=invalid_synthetic_code` → **`307`** `http://127.0.0.1:3200/login?error=auth_callback_failed` |
| 20 | Invalid redirect destination handling | **PASS** | `next=//evil.example/phish`, `next=https://evil.example/phish`, and `next=/\evil.example` all returned **`307`** `http://127.0.0.1:3200/login?error=auth_callback_failed` |

---

## 5. Three Consecutive Independent Recovery Runs

| Run | Synthetic Account | Landing Origin & Path | `/auth/me` on Reset | Update Status | Old Password | New Password | Reused Link | Host Switch |
|---:|---|---|---:|---:|---|---|---|---|
| 1 | `p05c01.r1.1798451812909@example.test` | `http://127.0.0.1:3200/reset-password` | **`200`** | **`200`** | **`401` rejected** | **`200` → `/dashboard`** | **`401` / `/login?error=auth_callback_failed`** | `false` |
| 2 | `p05c01.r2.1798451812909@example.test` | `http://127.0.0.1:3200/reset-password` | **`200`** | **`200`** | **`401` rejected** | **`200` → `/dashboard`** | **`401` / `/login?error=auth_callback_failed`** | `false` |
| 3 | `p05c01.r3.1798451812909@example.test` | `http://127.0.0.1:3200/reset-password` | **`200`** | **`200`** | **`401` rejected** | **`200` → `/dashboard`** | **`401` / `/login?error=auth_callback_failed`** | `false` |

---

## 6. Fresh Automated Regression Test Results (`2026-12-28`)

- `npm run typecheck`: **Exit 0**
- `npm run lint`: **Exit 0** (0 errors, 0 warnings)
- `npm test`: **Exit 0** — **`67 passed | 10 skipped (77)`** test files, **`414 passed | 74 skipped (488)`** tests
- `npm run build`: **Exit 0** — **`62/62`** static pages, `ƒ Proxy (Middleware)`
- `npm run test:e2e -- --workers=2`: **Exit 0** — **`57 passed (1.5m)`**

---

## 7. Cleanup & Tracked Synthetic Fixtures

The isolated Next.js dev server on port `3200` was terminated cleanly after the verification run. The following 4 synthetic accounts created in `Nexorium-Phase05B` are safely retained because `public.audit_logs` is enforced append-only (`prevent_audit_log_mutation()` trigger was not modified or disabled):
- `p05c01.reg.1798451812909@example.test`
- `p05c01.r1.1798451812909@example.test`
- `p05c01.r2.1798451812909@example.test`
- `p05c01.r3.1798451812909@example.test`

---

## 8. Remaining Risks & Scope

- `DEFECT-P05C-02` and `DEFECT-P05C-03` were intentionally not touched.
- No Supabase Cloud access, no `Nexorium-QA` access, no DB resets, no commits, no pushes, and no deployments.
- Stopped immediately after `DEFECT-P05C-01` awaiting explicit approval.
