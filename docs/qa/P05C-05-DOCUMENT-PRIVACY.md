# P05C-05 — Student Document Privacy, Storage Authorization & Cross-Student Isolation

**Date:** `2026-12-29`
**Branch:** `staging/nexorium-v1`
**Disposable Environment:** `Nexorium-Phase05-Privacy` (`127.0.0.1:3500`, API `58321`, Postgres `58322`, Mailpit `58324`, Shadow `58320` — stopped and removed after verification)
**Verdict:** **`FULLY VERIFIED`**

---

## 1. Executive Summary

Audited and live-verified all three private Supabase Storage buckets (`student-verification-docs`, `student-resumes`, `assignment-submissions`), all 12 `storage.objects` RLS policies, signed-URL API endpoints, cross-student & cross-college isolation, **`TC-STOR-07`**, signed-URL expiration, failed replacement consistency, and the remaining minor `P05C-04F/04G` gaps. **`42/42` live privacy & storage tests passed**, plus **`79/79` DB tests**, **`442/442` non-DB unit tests**, and **`63/63` Playwright E2E tests**.

---

## 2. Private Bucket Configuration

| Bucket | Public | Size Limit | Allowed MIME Types |
|---|---:|---:|---|
| `student-verification-docs` | `false` | `5 MiB` (`5,242,880`) | `application/pdf`, `image/jpeg`, `image/png`, `image/webp` |
| `student-resumes` | `false` | `5 MiB` (`5,242,880`) | `application/pdf` |
| `assignment-submissions` | `false` | `10 MiB` (`10,485,760`) | `application/pdf`, `application/zip`, `application/x-zip-compressed`, `image/png`, `image/jpeg`, `text/plain`, `application/json`, `text/markdown` |

All 3 buckets deny public URL access (`HTTP 400`).

---

## 3. Hardening & Fixes Applied

1. **`Cache-Control: private, no-store, no-cache, must-revalidate` added to signed-URL endpoints:**
   - [verification-doc-url/route.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/app/api/v1/admin/students/[userId]/verification-doc-url/route.ts)
   - [resume-url/route.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/app/api/v1/partner/applications/[applicationId]/resume-url/route.ts)
   - Matches existing `NO_STORE_HEADERS` on `assessments/submissions/[submissionId]/file/route.ts`.
2. **Duplicate role badge fix (`P05C-04F` minor gap):**
   - Deduplicated active roles via `Array.from(new Set(profile.roles))` in [AccountSettingsView.tsx](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/modules/account-lifecycle/components/AccountSettingsView.tsx).

---

## 4. Role-Based Authorization Matrix (Live Verified)

| Role / State | Verification Doc URL | Resume URL | Assignment File URL | Admin Deletions API |
|---|---:|---:|---:|---:|
| Anonymous | `401` | `401` | `401` | `401` |
| Owner Student | `200` (`no-store`) | — | — | `403` |
| Other Student (cross-student) | `403` | `403` | `403` | `403` |
| Other-College Student | `403` | — | — | — |
| Same-College Admin | `200` | `403` | — | `403` |
| Other-College Admin (cross-college) | `403` | — | — | — |
| Course Instructor | `403` | — | `200` (`no-store`) | `403` |
| Owning Partner | `403` | `200` (`no-store`) | `403` | `403` |
| Non-Owning Partner | — | `403` | — | — |
| Platform Admin | `200` (`no-store`) | `200` | `200` | `200` |
| Super Admin | `200` | — | — | `200` |
| Suspended / Deactivated / Anonymized Student | `403` | — | — | — |

---

## 5. Complete 42-Case Verification Summary (`42/42 PASS`)

- **`#01`–`#04` (DB/Storage):** All 3 buckets private; public URLs return `HTTP 400`.
- **`#05`–`#17` (API):** Verification doc signed-URL RBAC + `no-store` across all roles and lifecycle states.
- **`#18`–`#23` (API):** Resume signed-URL RBAC + `no-store`.
- **`#24`–`#28` (API):** Assignment submission signed-URL RBAC + `no-store`.
- **`#29`–`#38` (Direct Storage SDK & `TC-STOR-07`):** Owner download succeeds; **Student B** blocked from downloading, listing, uploading into Student A's folder, and deleting Student A's doc (`exists=1` intact); ordinary authenticated delete denied; cross-student resume & submission downloads blocked; cross-college admin blocked; same-college admin allowed.
- **`#39`–`#40` (Signed URL Lifecycle):** Signed URL valid before expiry (`HTTP 200`), rejected after expiry (`HTTP 400`); pre-issued signed URL remains valid until expiry after suspension (`HTTP 200` — documented Supabase Storage provider limitation).
- **`#41` (RBAC Closure):** Account deletion dashboard API verified across all 6 roles (`403,403,403,403,200,200`).
- **`#42` (Replacement Consistency):** Zero-byte replacement PDF rejected (`HTTP 400`) with previous DB document reference preserved (`samePath=true`).

---

## 6. Fresh Full Regression Results (`2026-12-29`)

| Check | Result |
|---|---|
| `npm run typecheck` | **Exit 0** |
| `npm run lint` | **Exit 0** (0 errors, 0 warnings) |
| `npm run fixtures:hls:verify` | **Exit 0** |
| `npm test` | **Exit 0** — `69 passed \| 13 skipped (82)` files, **`442 passed \| 79 skipped (521)`** unique tests |
| `npm run build` | **Exit 0** — **`68/68`** static pages |
| `npm run test:e2e -- --workers=2` | **Exit 0** — **`63 passed (1.7m)`** |
| Disposable PostgreSQL 17 DB suites (`26/26` migrations, `0` skipped) | **`79 / 79 PASS`** (`Group A` 42.7s, `Group B` 7.5s, `Group C` 23.7s) |

---

## 7. Remaining Limitations & Restrictions

- **Signed URL revocation:** Supabase Storage signed URLs are stateless bearer tokens that remain valid until their short expiry (`300s` in app APIs) even if the account is suspended mid-window.
- **No Supabase Cloud / `Nexorium-QA` / `Nexorium-Phase05B` modifications**, **no historical migration edits**, **no global Docker pruning**, **no commits/pushes/deployments**, and **`P05C-06` has not been started**.
- Disposable `Nexorium-Phase05-Privacy` stack stopped (`exit 0`) and `C:\Users\karti\Nexorium-Phase05-Privacy` deleted (`REMOVED_PRIVACY=True`).
