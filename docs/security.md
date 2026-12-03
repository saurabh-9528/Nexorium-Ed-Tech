# Security Architecture & Controls — Nexorium Ed Tech

## 1. Zero-Trust Server Enforcement Policy

All browser inputs—JSON bodies, query parameters, URL slugs, headers, and local storage—are **untrusted**.

- **Never Trust Client Identity Claims:** The server **never** accepts `user_id`, `role`, `college_id`, `verification_status`, or `payment_status` from client requests.
  - `user_id` is derived exclusively from the verified Supabase Auth session (`auth.getUser()`).
  - `role` and `college_id` (for `college_admin`) are queried from `public.user_roles` on the server.
  - `verification_status` is read from `public.student_profiles` on the server.
- **Strict Zod Schemas:** All API schemas strip or reject unknown properties (`.strict()`) so mass-assignment attacks cannot inject privileged fields.
- **Defense in Depth:** Authorization is enforced at **two independent layers**:
  1. **Application Layer:** Server RBAC & Tenant Guards in `src/shared/auth/`.
  2. **Database Layer:** PostgreSQL Row Level Security (RLS) policies on every table.

---

## 2. Authentication & Session Security

- **Identity Provider:** Supabase Auth manages password hashing (bcrypt/argon2), email confirmation, and JWT issuance.
- **HTTP-Only Secure Cookies:** Web sessions are stored in `HttpOnly`, `Secure`, `SameSite=Lax` cookies managed via `@supabase/ssr`. Tokens are never stored in `localStorage` or `sessionStorage`.
- **Session Verification:** Server routes and Server Components must call `supabase.auth.getUser()` (which validates the JWT against Supabase Auth) rather than trusting `getSession()` cookie data alone.
- **Account Recovery:** Password reset flows use short-lived, single-use signed tokens delivered via email. Resetting a password invalidates active refresh tokens.
- **Rate Limiting:** Sliding-window rate limits (IP + account/email key) are enforced on:
  - `/api/v1/auth/login`, `/api/v1/auth/register`, `/api/v1/auth/recover`
  - `/api/v1/students/verify/*` and ID-proof resubmission endpoints
  - `/api/v1/certificates/verify/*` (enumeration protection)

---

## 3. Authorization & Multi-Tenant Isolation

### Server RBAC Guards
Every protected route handler invokes `requireAuth(allowedRoles, options)` before executing domain services:
- Verifies active session and `profiles.is_active === true`.
- Confirms the user holds at least one matching role in `user_roles`.
- For `college_admin`, binds the request's `tenantCollegeId` strictly to `user_roles.college_id` (never from request params).

### PostgreSQL Row Level Security (RLS)
RLS is enabled on **100% of tables** in `public`:
- **`student_profiles`:**
  - Students can `SELECT` and `UPDATE` (non-privileged academic fields only; `verification_status`, `verification_method`, `verified_by` are protected by column-level triggers/RLS) their own row.
  - `college_admin` can `SELECT` only rows where `student_profiles.college_id = auth_college_id()`.
  - `platform_admin` and `super_admin` have explicit admin read/review policies.
- **`college_approved_students`:** Isolated strictly to `college_id = auth_college_id()` for `college_admin`, and global read/write for `platform_admin`/`super_admin`.
- **`submissions` & `applications`:** Visible only to the owning student, the assigned instructor/mentor (for course/project), or the owning `partner` (for their `job_posting_id`). Cross-student and cross-partner access is denied.
- **`audit_logs`:** `INSERT` allowed via server service context; `SELECT` restricted to `super_admin` (and scoped read for `platform_admin`); `UPDATE` and `DELETE` are **permanently denied** for all roles including `super_admin`.

---

## 4. Anti-Spoofing Verification Controls (Indian Colleges & Students)

A typed college name or roll number is **never** treated as proof of enrollment.

1. **Three-Path Onboarding:**
   - **Path A (`partner_college`):** Student selects a verified partner college from `colleges`.
   - **Path B (`non_partner_college`):** Student selects a listed non-partner college from `colleges`.
   - **Path C (`unlisted_college`):** Student submits a `college_addition_requests` record with official college name, university, state, district, website URL, and optional AISHE code. Their `student_profiles` row remains `pending_review` until a `platform_admin`/`super_admin` approves or merges the college.
2. **Three Authoritative Verification Methods:**
   - **`domain_email`:** Student verifies ownership (OTP/link) of an email matching `colleges.allowed_email_domains` (e.g., `@iitb.ac.in`).
   - **`whitelist_match`:** Student's `college_id` + `roll_number` (and optionally `institutional_email`) matches an unclaimed row in `college_approved_students`. Upon match, `is_claimed` is atomically set to `true` and bound to `user_id` to prevent duplicate claims.
   - **`document_review`:** Student uploads a college ID card / bonafide certificate to a private bucket. A `college_admin` (for their own `college_id` only) or `platform_admin`/`super_admin` reviews and approves or rejects with a mandatory `rejection_reason`.
3. **Resubmission Abuse Control:** Rejected students can update corrected fields/documents and resubmit, incrementing `resubmission_count`. Excessive failed resubmissions trigger cooldowns and admin flags.

---

## 5. File Upload Security

Applies to student ID proofs (`student_profiles.id_proof_storage_path`), assignment submissions (`submissions.file_storage_path`), and resumes (`applications.resume_storage_path`).

- **Private Buckets Only:** All sensitive documents are stored in private Supabase Storage buckets (`id-proofs`, `submissions`, `resumes`). Public bucket URLs are strictly forbidden.
- **Size & Extension Limits:**
  - ID Proofs: Max `5 MB`, allowed types: `image/jpeg`, `image/png`, `application/pdf`.
  - Resumes: Max `5 MB`, allowed type: `application/pdf`.
  - Submissions: Max `25 MB`, allowed types: `application/pdf`, `application/zip`.
- **MIME + Magic-Byte Validation:** The server inspects actual file magic bytes (e.g., `%PDF-`, `\xFF\xD8\xFF`, `\x89PNG`)—never trusting the client-supplied `Content-Type` header or filename extension.
- **Executable & Script Blocking:** `.exe`, `.sh`, `.bat`, `.js`, `.html`, `.svg` (XSS vector), and macro-enabled Office files are blocked.
- **UUID Renaming:** Uploaded files are renamed to `<domain>/<user_id>/<uuid>.<ext>` to prevent path traversal (`../`) and filename collisions.
- **Short-Lived Signed URLs:** Authorized viewers receive time-limited signed URLs (e.g., 60–120 seconds TTL) generated on the server after RBAC checks pass.

---

## 6. Payment & Webhook Security

- **Server-Side Pricing:** `payment_orders.amount_paise` is always fetched from `courses.price_paise` on the server. Client-submitted amounts or discounts are ignored.
- **Idempotency Keys:** `payment_orders.idempotency_key` (`UNIQUE`) prevents double-charging on network retries.
- **Razorpay HMAC-SHA256 Verification:**
  - Client checkout callback (`razorpay_order_id`, `razorpay_payment_id`, `razorpay_signature`) is verified on the server using `crypto.timingSafeEqual` against HMAC-SHA256(`order_id + "|" + payment_id`, `RAZORPAY_KEY_SECRET`).
  - Razorpay webhooks (`/api/v1/webhooks/razorpay`) verify the `X-Razorpay-Signature` header against the **raw request body** using `RAZORPAY_WEBHOOK_SECRET` before parsing JSON.
- **Authoritative Settlement:** Enrollment activation for paid courses occurs **only** after cryptographic verification succeeds and a `payment_transactions` row is recorded (deduplicated by `provider_payment_id UNIQUE`).

---

## 7. Secrets Management & Audit Log Hygiene

### Secrets Management
- `.env.example` contains **only** key names and non-secret placeholder descriptions.
- `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, and `RESEND_API_KEY` are **strictly server-only**. They must never be prefixed with `NEXT_PUBLIC_` or imported into files marked `'use client'`.
- CI runs secret-scanning checks to block commits containing API keys or `.env` files.

### `audit_logs` Hygiene
- Sensitive actions logged: role grants/revocations, student verification approvals/rejections, college addition approvals/rejections, manual enrollment overrides, payment refunds, and account suspensions.
- **Zero Secrets / Zero Raw PII Dumps:** `audit_logs.metadata` records only record IDs, state transitions (`from_status`, `to_status`), and concise reasons. It **never** stores passwords, JWTs, webhook secrets, full Aadhaar/ID numbers, or signed file URLs.
