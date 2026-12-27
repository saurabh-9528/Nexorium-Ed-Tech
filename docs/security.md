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
- **Proxy Session Refresh:** Root `src/proxy.ts` (Next.js 16 Proxy convention) validates Supabase sessions via `auth.getUser()`, refreshes SSR cookies, redirects anonymous `/dashboard/*` requests to `/login?next=...`, and redirects authenticated users away from `/login`, `/register`, and `/forgot-password`. Proxy checks are optimistic; role and tenant authorization remains enforced server-side by API guards and PostgreSQL RLS.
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
- **Size & Extension Limits (matching `src/shared/lib/file-validation.ts`):**
  - ID Proofs: Max `5 MB`, allowed types: `application/pdf`, `image/jpeg`, `image/png`, `image/webp`.
  - Resumes: Max `5 MB`, allowed type: `application/pdf`.
  - Assignment Submissions: Max `10 MB`, allowed types: `application/pdf`, `application/zip` (incl. `application/x-zip-compressed`), `image/jpeg`, `image/png`, `text/plain`, `application/json`, `text/markdown`.
- **MIME + Magic-Byte Validation:** For binary formats (PDF, JPEG, PNG, WebP, ZIP), the server inspects actual file magic bytes (e.g., `%PDF-`, `\xFF\xD8\xFF`, `\x89PNG`, `RIFF....WEBP`, `PK`)—never trusting the client-supplied `Content-Type` header or filename extension. Text-based submissions reject null bytes (`0x00`) and are served from private buckets as attachments (never rendered as HTML).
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
- **Authoritative Settlement (BUG-017 / P1-T01-C1):** Enrollment activation for paid courses occurs **only** after cryptographic verification succeeds and is performed by the single PostgreSQL RPC `public.process_razorpay_payment_webhook`. The function is `SECURITY DEFINER` with `SET search_path = ''` and fully schema-qualified references; `EXECUTE` is revoked from `PUBLIC`, `anon`, and `authenticated` and granted only to `service_role` (invoked via the server-only admin client). Corrective migration `20261226000002_bug017_c1_reconciliation_hardening.sql` replaces the function with the same signature and re-asserts those least-privilege grants; no tables, columns, or status values are added. No runtime or repository SQL string interpolation is used for webhook parameters.
- **Atomic, Row-Locked Settlement:** The RPC locks the matching `payment_orders` row `FOR UPDATE`, validates the webhook `amount` (exact equality, not `<`) and `currency` against the order, deduplicates on `webhook_event_id`/`gateway_payment_id` (conflicting reuse returns `conflict`), and writes the `payment_transactions` row, order status, and enrollment activation in one PostgreSQL transaction. Any failure rolls back all three, so a retry can never short-circuit on a half-written ledger row.
- **No Downgrade of Paid Orders or Completed Enrollments:** Trigger `trg_payment_orders_status_transition` enforces allowed order transitions (`created -> paid|failed|expired`, `failed|expired -> paid`, `paid -> refunded`; `refunded` terminal), so a late `payment.failed` event cannot downgrade a `paid` order. Settlement inserts an enrollment only when none exists; existing enrollments (`active`, `completed`, etc.), `progress_percent`, `completed_at`, and lesson progress are preserved.
- **Distinct Second Captures (P1-T01-C1):** A captured payment with a new `gateway_payment_id`/event id against an already-`paid` order is durably recorded as a reconciliation-required `payment_transactions` row (`raw_event_summary.reconciliationRequired = true`, with reason, existing captured transaction id, and amount/currency match flags). The RPC returns `reconciliation_required`; the order stays `paid`, enrollment and progress are untouched, and **no automatic refund** is performed. A structured `[PAYMENT_RECONCILIATION_REQUIRED]` server warning and one `payment.captured.reconciliation_required` audit log entry provide visibility; replay of the same event/payment id deduplicates to `already_processed`. A captured event on a `refunded` order is rejected as `invalid_state` with no writes.
- **Read-Only Historical Consistency Audit:** `tests/db/bug017-reconciliation-audit.sql` is a single `WITH ... SELECT` diagnostic (no `INSERT`/`UPDATE`/`DELETE`/DDL, no automatic corrections or enrollment activation) returning only internal UUIDs and payment metadata (no names, emails, or phone numbers). It is verified under a read-only transaction with before/after row-count checks (TC-035) and is intended for a read replica or maintenance session; any findings require separately approved manual remediation.

---

## 7. Secrets Management & Audit Log Hygiene

### Secrets Management
- `.env.example` contains **only** key names and non-secret placeholder descriptions.
- `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RESEND_API_KEY`, `MUX_TOKEN_SECRET`, `MUX_WEBHOOK_SECRET`, `MUX_SIGNING_KEY_ID`, and `MUX_SIGNING_PRIVATE_KEY` are **strictly server-only**. They must never be prefixed with `NEXT_PUBLIC_` or imported into files marked `'use client'`.
- `NEXT_PUBLIC_RAZORPAY_KEY_ID` is intentionally public (for browser `checkout.js` initialization) and must match the server-side `RAZORPAY_KEY_ID`.
- CI runs secret-scanning checks to block commits containing API keys or `.env` files.

### Protected Video Playback Security (BUG-016 / P1-T03)
- **Fail-Closed Signing:** `MuxVideoStreamingProvider` defaults to `policy: "signed"` and requires valid server-side `MUX_SIGNING_KEY_ID` and `MUX_SIGNING_PRIVATE_KEY` (PEM or base64-encoded RSA private key). Missing or invalid keys return controlled `503` responses and **never** fall back to unsigned URLs.
- **Explicit Public Previews:** Unsigned playback URLs are issued only when a lesson is explicitly flagged `is_free_preview = true` on a `published` course (`policy: "public"`).
- **Server-Side Authorization & Expiration:** `GET /api/v1/courses/[courseId]/lessons/[lessonId]/playback` verifies active authenticated session, course publication status, lesson-to-course membership, and `active`/`completed` enrollment (or owning instructor/`platform_admin`/`super_admin`). Signed RS256 JWT tokens carry bounded TTL (`60s`–`14400s`, default `3600s`). Renewal re-checks server entitlement.
- **Response Caching:** Playback endpoints emit `Cache-Control: private, no-store, no-cache, must-revalidate`, `Pragma: no-cache`, and `Expires: 0`.
- **Provider Policy Boundary:** Existing Mux assets must be verified in the Mux Dashboard to use `playback_policies: ["signed"]` (**EXTERNAL VERIFICATION PENDING**).

### `audit_logs` Hygiene
- Sensitive actions logged: role grants/revocations, student verification approvals/rejections, college addition approvals/rejections, manual enrollment overrides, payment refunds, and account suspensions.
- **Zero Secrets / Zero Raw PII Dumps:** `audit_logs.metadata` records only record IDs, state transitions (`from_status`, `to_status`), and concise reasons. It **never** stores passwords, JWTs, webhook secrets, full Aadhaar/ID numbers, or signed file URLs.
