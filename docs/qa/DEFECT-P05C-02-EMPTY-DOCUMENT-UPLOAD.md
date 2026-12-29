# DEFECT-P05C-02 — Empty Document Upload Validation and File Integrity Verification

**Date:** `2026-12-28`
**Live Verification Window:** `2026-12-28T10:03:02.643Z` – `2026-12-28T10:05:32.166Z`
**Branch:** `staging/nexorium-v1`
**Environment:** Isolated **`Nexorium-Phase05B`** (`http://127.0.0.1:55321`, DB `127.0.0.1:55322`, Mailpit `127.0.0.1:55324`, private bucket `student-verification-docs`) + isolated app snapshot (`C:\Users\karti\Nexorium-Phase05B\app`, `http://127.0.0.1:3200`)
**Verdict:** **`FIXED AND VERIFIED`**

---

## 1. Executive Summary

Phase 05C reported that a direct raw Supabase Storage API upload of a `0`-byte PDF returned `HTTP 200`. A full audit of every layer in the student document upload flow confirmed:
- **Raw Storage Layer:** Still accepts `0`-byte PDFs (`HTTP 200`) because Supabase Storage bucket configuration enforces `file_size_limit` (`5 MiB` = `5,242,880` bytes) and `allowed_mime_types`, not a minimum byte count.
- **Server Service Layer (`validateVerificationDocumentBuffer` + `uploadStudentVerificationDoc`):** Already rejected `0`-byte files, oversized files, invalid MIME types, and mismatched magic bytes **before** touching Storage, PostgreSQL, audit logs, or notifications.
- **Confirmed Gaps Hardened (Minimal Fixes):**
  1. **Client-side (`StudentOnboardingWizard.tsx`):** Previously had no client-side empty-file, filename, size, or MIME validation—allowing a user to select a `0`-byte PDF, click Upload, and send a multipart request to the server.
  2. **API Route (`POST /api/v1/students/me/verification-doc`):** Previously did not reject missing/blank filenames (`file.name.trim() === ""`) or short-circuit `file.size === 0` / `file.size > 5 MiB` before calling `await file.arrayBuffer()`.
  3. **Consistent Error Messaging (`file-validation.ts`):** Standardized the zero-byte error message to `"Empty files are not allowed. Please upload a valid document."` across client, API route, and buffer validator.

---

## 2. Files Modified

- [StudentOnboardingWizard.tsx](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/modules/students/components/StudentOnboardingWizard.tsx) — added `validateClientVerificationFile(file)` on file selection and submit; clears invalid selection, resets file input via `ref`, preserves entered academic details, keeps upload button disabled, and displays clear error feedback before any network request.
- [route.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/app/api/v1/students/me/verification-doc/route.ts) — added early validation for missing/blank filename, `file.size === 0`, and `file.size > MAX_VERIFICATION_DOC_BYTES` before buffering the upload body.
- [file-validation.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/shared/lib/file-validation.ts) — standardized empty-file message to `"Empty files are not allowed. Please upload a valid document."`.
- [file-validation.test.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/shared/lib/__tests__/file-validation.test.ts) — added 6 regression tests (zero-byte PDF/JPEG/PNG/WebP, unsupported `text/plain`, exact 5 MiB PDF).
- [students.service.test.ts](file:///c:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech/src/modules/students/__tests__/students.service.test.ts) — added 2 regression tests confirming rejected uploads/replacements do not call Storage upload, DB update, or audit logger.

No bucket policies or historical migrations were modified.

---

## 3. Application vs Raw Storage Behavior

| Layer | Zero-byte PDF Result | Notes |
|---|---|---|
| Raw Supabase Storage API (`POST /storage/v1/object/student-verification-docs/...`) | **`HTTP 200`** | Expected bucket-layer behavior (enforces max 5 MiB & MIME, not min size). Private bucket ACLs unchanged. |
| Browser Client (`StudentOnboardingWizard.tsx`) | **Blocked before submit (`0` network calls)** | Displays `"Empty files are not allowed. Please upload a valid document."`; upload button disabled; academic details preserved. |
| API Route (`POST /api/v1/students/me/verification-doc`) | **`HTTP 400 VALIDATION_ERROR`** | Short-circuits before `arrayBuffer()` with `"Empty files are not allowed. Please upload a valid document."`. |
| Buffer Validator (`validateVerificationDocumentBuffer`) | **`ApiError(400, VALIDATION_ERROR)`** | Rejects empty buffers, oversized buffers, unsupported MIME types, and invalid/mismatched magic bytes before Storage/DB writes. |

---

## 4. Complete 20-Case Live Validation Test Matrix

Executed against `http://127.0.0.1:3200/api/v1/students/me/verification-doc` using authenticated synthetic student sessions on `Nexorium-Phase05B`:

| # | Case | Expected | Actual | Error Code / Status |
|---:|---|---:|---:|---|
| 01 | Valid PDF | `200` | **`200`** | `pending_review` (UUID path) |
| 02 | Valid JPEG | `200` | **`200`** | `pending_review` (UUID path) |
| 03 | Valid PNG | `200` | **`200`** | `pending_review` (UUID path) |
| 04 | Valid WEBP | `200` | **`200`** | `pending_review` (UUID path) |
| 05 | Missing file | `400` | **`400`** | `VALIDATION_ERROR` — Missing verification document file. |
| 06 | Zero-byte PDF | `400` | **`400`** | `VALIDATION_ERROR` — Empty files are not allowed. Please upload a valid document. |
| 07 | Zero-byte JPEG | `400` | **`400`** | `VALIDATION_ERROR` — Empty files are not allowed. Please upload a valid document. |
| 08 | Zero-byte PNG | `400` | **`400`** | `VALIDATION_ERROR` — Empty files are not allowed. Please upload a valid document. |
| 09 | Zero-byte WEBP | `400` | **`400`** | `VALIDATION_ERROR` — Empty files are not allowed. Please upload a valid document. |
| 10 | Unsupported plain text | `400` | **`400`** | `VALIDATION_ERROR` — Unsupported file type. Allowed formats: PDF, JPEG, PNG, WebP. |
| 11 | Valid file below max size (1 MiB) | `200` | **`200`** | `pending_review` |
| 12 | Valid file exactly 5 MiB (`5,242,880` B) | `200` | **`200`** | `pending_review` |
| 13 | Exceeding 5 MiB by 1 byte (`5,242,881` B) | `400` | **`400`** | `VALIDATION_ERROR` — File size exceeds the maximum allowed limit of 5 MB. |
| 14 | Filename containing spaces | `200` | **`200`** | Safe UUID storage path assigned |
| 15 | Unicode filename | `200` | **`200`** | Safe UUID storage path assigned |
| 16 | Missing filename | `400` | **`400`** | `VALIDATION_ERROR` — Verification document must include a valid filename. |
| 17 | Invalid/corrupted PDF content (HTML/script) | `400` | **`400`** | `VALIDATION_ERROR` — Invalid or corrupted file signature... |
| 18 | Repeated valid upload (first) | `200` | **`200`** | `pending_review` |
| 19 | Replacement of existing valid document | `200` | **`200`** | Distinct new UUID path persisted |
| 20 | Invalid replacement preserving previous doc | `400` | **`400`** | `VALIDATION_ERROR` — Empty files are not allowed. Please upload a valid document. |

---

## 5. Browser Verification & Data Consistency

- **Playwright Chromium (`/dashboard/onboarding`):**
  - Selecting `empty.pdf` (`0` bytes):
    - Displayed `"Empty files are not allowed. Please upload a valid document."`
    - **`emptyPdfNetworkCalls: 0`** (blocked client-side before submission)
    - Upload button remained disabled (`true`)
    - Database `id_proof_storage_path` stayed `null`
  - Selecting valid replacement `valid id proof.pdf` (`128` bytes):
    - `POST /api/v1/students/me/verification-doc` returned **`200`**
    - `student_profiles.verification_status` updated to `pending_review`
    - Database `id_proof_storage_path` matched API response
    - Persisted across page reload (`persistedAfterReload: true`)
- **Failed Replacement Consistency (Cases 18–20):**
  - `pathsDistinctOnReplacement: true`
  - `storageObjectCountBeforeInvalid: 2` → `storageObjectCountAfterInvalid: 2`
  - `previousDocPreservedInDb: true`
  - `statusUnchangedAfterInvalid: true`
- **`DEFECT-P05C-01` Origin Regression:**
  - `observedAppOrigins: ["http://127.0.0.1:3200"]` (zero unexpected `localhost` redirects)

---

## 6. Fresh Automated Regression Results (`2026-12-28`)

- `npm run typecheck`: **Exit 0**
- `npm run lint`: **Exit 0** (0 errors, 0 warnings)
- `npm test`: **Exit 0** — **`67 passed | 10 skipped (77)`** test files, **`422 passed | 74 skipped (496)`** tests (`+8` new DEFECT-P05C-02 tests vs prior `414` baseline)
- `npm run fixtures:hls:verify`: **Exit 0**
- `npm run build`: **Exit 0** — **`62/62`** static pages, `ƒ Proxy (Middleware)`
- `npm run test:e2e -- --workers=2`: **Exit 0** — **`57 passed (1.4m)`**

---

## 7. Cleanup & Scope

- **Storage cleanup:** Deleted all **`12`** synthetic storage objects created during this task.
- **Process cleanup:** Isolated Next.js dev server on port `3200` stopped cleanly. Both Docker Supabase stacks left running.
- **Audit logs:** `10` synthetic test accounts (`p05c02.ui.*`, `p05c02.m1..m9.*@example.test`) retained safely due to append-only `public.audit_logs` protections. Trigger was not disabled or modified.
- **Scope:** No Supabase Cloud access, no `Nexorium-QA` access, no DB reset, no commits/pushes, and `DEFECT-P05C-03` untouched.
- **Note:** The 74 skipped tests in `npm test` are database-backed Vitest suites that require a separate disposable `TEST_DATABASE_URL` and were not run against `Nexorium-Phase05B` to avoid any database mutation/reset risk.
