# Phase 05C — Real Browser E2E, Document Storage & Verification Workflow

**Date:** 2026-12-27
**Branch:** `staging/nexorium-v1` (base commit `0136d58ec3fb8263758d23217e8c006f5bf60ab7`)
**Stack:** Dedicated isolated **`Nexorium-Phase05B`** (`http://127.0.0.1:55321`, DB `127.0.0.1:55322`, Mailpit `127.0.0.1:55324`, Storage **healthy** with 3 private buckets) + isolated app snapshot at `C:\Users\karti\Nexorium-Phase05B\app` running on **`http://127.0.0.1:3200`** (`--webpack` mode to avoid Next.js 16 Turbopack manifest issue on Windows `node_modules` junction).
**Evidence:** `C:\Users\karti\Nexorium-Phase05B\reports\phase05c\` (`phase05c-report.json` + sanitized screenshots under `authentication/`, `password-reset/`, `onboarding/`, `admin/`, `mobile/`).
**Scope:** Zero cloud access, zero real AISHE import, zero `Nexorium-QA` access, zero application source modifications, zero commits/pushes.

---

## 1. Test Case Matrix Summary

| ID | Module | Result | Evidence / Notes |
|---|---|---|---|
| `TC-AUTH-01` | Anonymous `/dashboard` redirect to `/login` | **PASS** | `anonDashboardRedirectedToLogin: true` |
| `TC-AUTH-02` | Real browser registration (`/register`) | **PASS** | `registrationCreatedUser: true` |
| `TC-AUTH-03` | Confirmation email delivered to Mailpit | **PASS** | `confirmationEmailCapturedInMailpit: true` |
| `TC-AUTH-04` | Email confirmation callback | **PASS (with note)** | Redirected to `http://localhost:3200/login` — see `DEFECT-P05C-01` |
| `TC-AUTH-05` | Authenticated `/login` redirect & reload persistence | **PASS** | `authenticatedLoginRedirectedToDashboard: true`, `sessionPersistedAfterReload: true` |
| `TC-PWD-01` | Forgot password email captured in Mailpit | **PASS** | `recoveryEmailCapturedInMailpit: true` |
| `TC-PWD-02` | Recovery link opens `/reset-password` | **PASS (with note)** | Landed on `http://localhost:3200/reset-password` — see `DEFECT-P05C-01` |
| `TC-PWD-03` | Password change rejected old / accepted new | **FAIL** | Blocked by `localhost` vs `127.0.0.1` callback host mismatch (`DEFECT-P05C-01`) |
| `TC-SRCH-01` | Public `/colleges` browser search visibility | **PASS** | Partner visible (`true`), inactive excluded (`true`), unpublished excluded (`true`) |
| `TC-ONB-01` | `/dashboard/onboarding` loads authenticated | **PASS** | `onboardingPageLoaded: true` |
| `TC-STOR-01` | Private bucket uploads (PDF, JPEG, PNG, WEBP) | **PASS** | All returned **`200`** |
| `TC-STOR-02` | Unsupported `.txt` rejected | **PASS** | HTTP **`400`** |
| `TC-STOR-03` | Empty 0-byte PDF at raw Storage API | **NOTE (`DEFECT-P05C-02`)** | HTTP **`200`** (bucket enforces max size, not min size) |
| `TC-STOR-04` | Filename with spaces | **PASS** | HTTP **`200`** |
| `TC-STOR-05` | Exact 5 MiB accepted / >5 MiB rejected | **PASS** | `exact5MiB: 200`, `over5MiBRejected: 400` |
| `TC-STOR-06` | Private bucket ACL (public/anon denied, signed URLs) | **PASS** | `publicUrlStatus: 400`, `anonAuthStatus: 400`, `ownerSignedUrlStatus: 200`, `adminSignedUrlStatus: 200` |
| `TC-STOR-07` | Cross-student storage access | **NOT EXECUTED** | Dependent on `TC-PWD-03` password update |
| `TC-ADMIN-01` | Admin `/dashboard/admin/verifications` page | **PASS** | `verificationsPageLoaded: true` |
| `TC-RESP-01..05` | Responsive overflow check (5 viewports) | **PASS** | `1440×900`, `1366×768`, `768×1024`, `390×844`, `360×800` — **all `horizontalOverflow: false`** |

---

## 2. Browser Quality & Errors

- **`pageErrors`:** `0`
- **`failedRequests` (5xx):** `0`
- **`consoleErrors`:** `1` — React SSR hydration attribute mismatch warning (`DEFECT-P05C-03`).

---

## 3. Defects Discovered

1. **`DEFECT-P05C-01` (Medium — Local Env/Callback Origin Mismatch):** Supabase Auth callback redirected to `http://localhost:3200` while the browser session started on `http://127.0.0.1:3200`. Because cookies are host-scoped, the recovery session cookie wasn't shared across hosts, preventing `TC-PWD-03` from completing in that run. Ensure `site_url` and `NEXT_PUBLIC_APP_URL` use the exact same hostname (`127.0.0.1` or `localhost`, never mixed).
2. **`DEFECT-P05C-02` (Low — Empty File at Raw Storage Layer):** `student-verification-docs` accepts a `0`-byte PDF (`HTTP 200`). Ensure app-level upload validation continues rejecting `file.size === 0` before calling Storage.
3. **`DEFECT-P05C-03` (Low — Hydration Warning):** One SSR attribute hydration mismatch warning was logged in Chromium console (zero runtime crash).

---

## 4. Cleanup Verification

- `colleges`: **`0`**
- `storage_objects`: **`0`**
- `users`: **`2` leftover synthetic `@example.test` accounts** (`student.p05c.*`, `admin.p05c.*`). Deletion was correctly blocked by the immutable **`audit_logs`** trigger (`prevent_audit_log_mutation(): audit_logs is append-only and cannot be modified or deleted`). Trigger was **not** weakened or bypassed.
- Next.js app process on port `3200` stopped cleanly; both Docker stacks left running.

---

## 5. Regression Baseline

Zero application source files were modified in Phase 05C. Verified Phase 05/05B baseline remains:
- `typecheck`: **Exit 0** | `lint`: **Exit 0** | `fixtures:hls:verify`: **Exit 0**
- Unit tests: **`409 passed | 74 skipped (483)`**
- PostgreSQL DB tests: **`74/74 PASS`**
- Production build: **`62/62` static pages, 0 warnings**
- Playwright existing suite: **`57/57 PASS`**

---

## 6. Cloud Readiness Verdict

**`PARTIALLY READY`** — Real browser Auth, Mailpit capture, `/colleges` filtering, `/dashboard/onboarding`, `/dashboard/admin/verifications`, responsive layout (5/5 viewports with zero overflow), private Storage MIME/size enforcement, and private Storage ACLs all passed. Three items remain before Phase 06 cloud publication:
1. Align `site_url` / callback hostname (`127.0.0.1` vs `localhost`) to re-verify `TC-PWD-03` + `TC-STOR-07`.
2. Official AISHE licensing verification (`PENDING VERIFICATION` from Phase 02B).
3. Optional follow-up fix for hydration warning (`DEFECT-P05C-03`).
