# REST API Documentation (`/api/v1/*`) — Nexorium Ed Tech

## 1. Global API Conventions

- **Base Path:** `/api/v1`
- **Content-Type:** `application/json` (except `multipart/form-data` for file uploads and raw body for webhooks).
- **Authentication:**
  - **Web:** HTTP-only `Secure`, `SameSite=Lax` Supabase Auth session cookies.
  - **Mobile / API Clients:** `Authorization: Bearer <supabase_access_token>` header.
  - **Webhooks:** Provider-specific cryptographic signature headers (e.g., `X-Razorpay-Signature`).
- **Validation:** Every request body, query string, and path parameter is parsed through a strict Zod schema (`.strict()`). Unknown fields return `400 VALIDATION_ERROR`.
- **Standard Success Envelope:**
  ```json
  {
    "success": true,
    "data": { },
    "meta": {
      "requestId": "req_01J...",
      "pagination": { "page": 1, "limit": 20, "total": 142 }
    }
  }
  ```
- **Standard Error Envelope (Safe, No Stack Traces):**
  ```json
  {
    "success": false,
    "error": {
      "code": "FORBIDDEN",
      "message": "Verification required before applying to placement opportunities.",
      "details": null
    },
    "meta": { "requestId": "req_01J..." }
  }
  ```
- **Standard HTTP Status Codes:** `200 OK`, `201 Created`, `400 Bad Request` (Zod validation), `401 Unauthorized`, `403 Forbidden`, `404 Not Found`, `409 Conflict` (duplicate/idempotency), `422 Unprocessable Entity` (invalid state transition), `429 Too Many Requests`, `500 Internal Server Error` (generic message only; full error logged to Sentry).
- **Rate Limiting:** Enforced per IP + User/Email via sliding window:
  - Auth & recovery endpoints: `5–10 req / min`
  - Student verification / ID upload / resubmission: `5 req / 15 min`
  - Public certificate verification: `30 req / min`
  - Standard authenticated reads/writes: `120 req / min`

---

## 2. Auth & Recovery (`/api/v1/auth/*`)

| Method | Path | Allowed Roles | Request Schema Fields | Response & Security Checks |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/auth/register` | Public | `email`, `password`, `fullName`, `mobile` | Creates Supabase Auth user; DB trigger creates `profiles` (`account_status='pending'`) + default `student` role. Never accepts `role` from body. Rate-limited. |
| `POST` | `/api/v1/auth/login` | Public | `email`, `password` | Verifies credentials, blocks `suspended` accounts, sets HTTP-only cookies, writes `audit_logs`. Rate-limited. |
| `POST` | `/api/v1/auth/logout` | Authenticated | None | Invalidates session and clears HTTP-only cookies. |
| `POST` | `/api/v1/auth/recover` | Public | `email` | Sends password reset link. Always returns `200` with generic message to prevent email enumeration. Rate-limited. |
| `POST` | `/api/v1/auth/resend-verification` | Public | `email` | Resends signup confirmation link. Always returns `200` with generic message. Rate-limited. |
| `POST` | `/api/v1/auth/update-password` | Authenticated | `password` | Updates password for authenticated session and writes `audit_logs`. |
| `GET` | `/api/v1/auth/me` | Authenticated | None | Returns authenticated `profile`, `user_roles`, and `partnerCollegeId` from DB. |
| `GET` | `/api/v1/users/me` | Authenticated | None | Returns full `UserProfileDTO` with roles. |
| `PATCH` | `/api/v1/users/me` | Authenticated | `fullName?`, `mobile?` | Strict `.strict()` schema; blocks self-modifying `email`, `accountStatus`, or `user_roles`. |
| `PATCH` | `/api/v1/admin/users/:userId/status` | `platform_admin`, `super_admin` | `status` (`pending`\|`active`\|`suspended`), `reason` | Blocks modifying `super_admin` unless actor is `super_admin`. Writes `audit_logs`. |
| `POST` | `/api/v1/admin/users/:userId/roles` | `super_admin` | `role`, `collegeId?` | Assigns role; `college_admin` requires active partner `collegeId`. Writes `audit_logs`. |

---

## 3. Colleges & Unlisted College Requests (`/api/v1/colleges/*`, `/api/v1/admin/colleges/*`)

| Method | Path | Allowed Roles | Request Schema Fields | Response & Security Checks |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/colleges` | Public / Authenticated | Query: `q?`, `state?`, `district?`, `universityName?`, `isPartner?`, `page?`, `limit?` | Returns paginated active `colleges`. |
| `POST` | `/api/v1/colleges/requests` | Authenticated | `collegeName`, `universityName`, `state`, `district`, `websiteUrl?`, `aisheCode?` | Creates `college_addition_requests` (`status='pending'`) after duplicate check. |
| `GET` | `/api/v1/admin/colleges/requests` | `platform_admin`, `super_admin` | Query: `status?`, `page?`, `limit?` | Lists unlisted college requests for review. |
| `PATCH` | `/api/v1/admin/colleges/requests/:requestId` | `platform_admin`, `super_admin` | `decision` (`approved` \| `rejected`), `reviewerNotes?`, `emailDomain?`, `isPartner?` | Approves (creates `colleges` row) or rejects with notes. Writes `audit_logs`. |
| `POST` | `/api/v1/colleges/:collegeId/approved-students` | `college_admin`, `platform_admin`, `super_admin` | `entries[]` (`rollNumber`, `studentEmail?`, `academicYear?`) | Bulk-upserts `college_approved_students`. `college_admin` strictly scoped to own partner `collegeId`. |

---

## 4. Student Registration, Verification & Resubmission (`/api/v1/students/*`, `/api/v1/admin/students/*`)

| Method | Path | Allowed Roles | Request Schema Fields | Response & Security Checks |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/students/me` | `student` | None | Returns the authenticated student's `student_profiles` record. |
| `PUT` | `/api/v1/students/me/academics` | `student` | `registrationCategory`, `state`, `district`, `universityName`, `collegeId?`, `collegeAdditionRequestId?`, `collegeNameSnapshot?`, `degree`, `courseName`, `department`, `academicYear`, `semester`, `rollNumber` | Saves academic profile; runs automated Partner College verification (`domain_email` or `approved_list`); never auto-verifies non-partner colleges. |
| `POST` | `/api/v1/students/me/verification-doc` | `student` | `multipart/form-data`: `file` (PDF/JPEG/PNG/WebP `<=5MB`) | Rate-limited. Validates magic bytes, stores at UUID path in private `student-verification-docs` bucket, sets `pending_review`. |
| `POST` | `/api/v1/students/me/resubmit` | `student` | Same as `PUT /api/v1/students/me/academics` | Allowed only when `verification_status === 'rejected'` and `resubmission_count < 3`. Increments `resubmission_count`. |
| `GET` | `/api/v1/admin/students/verifications` | `college_admin`, `platform_admin`, `super_admin` | Query: `status?`, `page?`, `limit?` | Lists verification queue; `college_admin` strictly scoped to own partner `collegeId`. |
| `PATCH` | `/api/v1/admin/students/:userId/verify` | `college_admin`, `platform_admin`, `super_admin` | `decision` (`verified` \| `rejected`), `rejectionReason?` | Enforces cross-college isolation; updates verification status and writes `audit_logs`. |
| `GET` | `/api/v1/admin/students/:userId/verification-doc-url` | `student` (own), `college_admin` (scoped), `platform_admin`, `super_admin` | None | Generates short-lived (300s) signed URL for private ID proof. |

---

## 5. Courses, Enrollments & Assessments (`/api/v1/courses/*`, `/api/v1/enrollments/*`, `/api/v1/assessments/*`)

| Method | Path | Allowed Roles | Request Schema Fields | Response & Security Checks |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/courses` | Public / Authenticated | Query: `q?`, `level?`, `page?`, `limit?` | Returns published courses (`pricePaise`, `requiresVerifiedStudent`, `level`). |
| `POST` | `/api/v1/courses` | `instructor`, `platform_admin`, `super_admin` | `title`, `slug`, `subtitle?`, `description`, `level`, `pricePaise`, `requiresVerifiedStudent`, `status` | Creates course bound to `actor.userId`. |
| `GET` | `/api/v1/courses/:slugOrId` | Public / Authenticated | Path: `slugOrId` | Returns syllabus; hides protected lesson bodies/playback URLs unless `isFreePreview` or enrolled/staff. |
| `PATCH` | `/api/v1/courses/:courseId` | `instructor` (owner), `platform_admin`, `super_admin` | `title?`, `subtitle?`, `description?`, `level?`, `pricePaise?`, `requiresVerifiedStudent?`, `status?` | Enforces course ownership (`instructorId === actor.userId`). |
| `POST` | `/api/v1/courses/:courseId/modules` | `instructor` (owner), `platform_admin`, `super_admin` | `title`, `sortOrder` | Appends module after course ownership check. |
| `POST` | `/api/v1/courses/:courseId/modules/:moduleId/lessons` | `instructor` (owner), `platform_admin`, `super_admin` | `title`, `contentType`, `markdownContent?`, `muxPlaybackId?`, `isFreePreview`, `durationSeconds`, `sortOrder` | Appends lesson after course/module ownership check. |
| `GET` | `/api/v1/courses/:courseId/lessons/:lessonId/playback` | Public (if `isFreePreview` on `published` course); authenticated `student` (enrolled `active`/`completed`), owning `instructor`, `platform_admin`, `super_admin` for protected lessons | Path: `courseId` (UUID), `lessonId` (UUID) | Server-authorized Mux playback (`BUG-016 / P1-T03`). Returns `{ lessonId, courseId, title, playbackUrl, isSigned, expiresAt, durationSeconds }`. Protected lessons require valid server-side `MUX_SIGNING_KEY_ID` + `MUX_SIGNING_PRIVATE_KEY` (`503` fail-closed; never returns unsigned fallback). Sets `Cache-Control: private, no-store, no-cache, must-revalidate`, `Pragma: no-cache`, `Expires: 0` on every response. |
| `GET` | `/api/v1/enrollments/me` | Authenticated | None | Lists student's enrollments with course metadata and progress. |
| `POST` | `/api/v1/enrollments` | `student` | `courseId` | Enrolls **only** in free published courses (`pricePaise === 0`); rejects paid courses (`402 PAYMENT_REQUIRED`) and unverified students when `requiresVerifiedStudent === true`. |
| `POST` | `/api/v1/enrollments/:courseId/lessons/:lessonId/complete` | `student` (enrolled) | None | Marks lesson completed, recalculates `progressPercent`, auto-completes enrollment at `100%`. |
| `GET` | `/api/v1/courses/:courseId/assignments` | Enrolled `student`, `instructor` (owner), `platform_admin`, `super_admin` | None | Lists course assignments after enrollment/ownership check. |
| `POST` | `/api/v1/courses/:courseId/assignments` | `instructor` (owner), `platform_admin`, `super_admin` | `moduleId?`, `title`, `instructions`, `dueAt?`, `maxScore`, `allowFileUpload` | Creates assignment after course ownership check. |
| `POST` | `/api/v1/assessments/:assignmentId/submit` | `student` (enrolled) | `submissionText?`, optional `file` (`multipart/form-data`, `<=10MB`) | Validates magic bytes, stores in private `assignment-submissions` bucket, blocks overwriting `graded` submissions. |
| `GET` | `/api/v1/assessments/:assignmentId/submissions` | `instructor` (owner), `mentor`, `platform_admin`, `super_admin` | None | Lists submissions for an assignment after ownership check. |
| `PATCH` | `/api/v1/assessments/submissions/:submissionId/grade` | `instructor` (owner), `mentor`, `platform_admin`, `super_admin` | `status` (`graded`\|`resubmission_requested`), `score?`, `feedback`, `expectedSubmittedAt?` | Enforces `0 <= score <= maxScore`, course ownership, and optional optimistic concurrency check (`expectedSubmittedAt` mismatch returns `409 CONFLICT`); writes `audit_logs`. (`BUG-027 / P2-T03`). |
| `GET` | `/api/v1/assessments/submissions/:submissionId/file` | `instructor` (owner), `mentor`, `platform_admin`, `super_admin` | Path: `submissionId` (UUID) | Re-validates staff role and course ownership; returns bounded 300s signed URL (`{ assignmentId, fileName, url, expiresAt }`) from private `assignment-submissions` bucket. `Cache-Control: private, no-store`. (`BUG-027 / P2-T03`). |
| `GET` | `/api/v1/assessments/:assignmentId/submission/me` | `student` (enrolled) | Path: `assignmentId` (UUID) | Returns student-safe latest submission view (`status`, `score`, `percentage`, `feedback`, `submittedAt`, `gradedAt`, `submittedFileName`, `canResubmit`). Excludes internal storage paths and grader PII. `Cache-Control: private, no-store`. (`BUG-026 / P2-T02`). |
| `GET` | `/api/v1/assessments/:assignmentId/submission/me/file` | `student` (enrolled owner) | Path: `assignmentId` (UUID) | Re-validates role, enrollment, and ownership; returns bounded 300s signed URL (`{ assignmentId, fileName, url, expiresAt }`) from private `assignment-submissions` bucket. `Cache-Control: private, no-store`. (`BUG-026 / P2-T02`). |

---

## 6. Projects, Internships & Placements (`/api/v1/projects/*`, `/api/v1/internships/*`, `/api/v1/placements/*`)

| Method | Path | Allowed Roles | Request Schema Fields | Response & Security Checks |
| :--- | :--- | :--- | :--- | :--- |
| `GET` / `POST` | `/api/v1/projects` | Authenticated (`GET`); `mentor`, `instructor`, `platform_admin`, `super_admin`, verified `student` with `mentorId` (`POST`) | `title`, `description`, `domain`, `difficulty`, `maxTeamSize`, `mentorId?`, `courseId?` | Lists projects with members/milestones or creates project. |
| `POST` | `/api/v1/projects/:projectId/join` | `student` | None | Enforces `maxTeamSize` capacity and duplicate prevention; assigns `lead` to first member. |
| `POST` | `/api/v1/projects/:projectId/milestones` | `mentor`, `instructor`, `platform_admin`, `super_admin` | `title`, `description`, `dueAt?` | Creates project milestone. |
| `PATCH` | `/api/v1/projects/milestones/:milestoneId/submit` | `student` (team member) | `submissionUrl` (`https://`) | Enforces project team membership. |
| `PATCH` | `/api/v1/projects/milestones/:milestoneId/review` | `mentor` (assigned), `instructor`, `platform_admin`, `super_admin` | `decision` (`approved` \| `changes_requested`), `feedback` | Enforces assigned mentor/staff ownership and writes `audit_logs`. |
| `GET` / `POST` | `/api/v1/internships` | Authenticated (`GET`); `partner`, `platform_admin`, `super_admin` (`POST`) | `organizationName`, `title`, `description`, `locationMode`, `location?`, `stipendOrCtcText`, `targetCollegeId?`, `allowedDegrees`, `minAcademicYear`, `applicationDeadline` | `GET` computes live student eligibility (`isEligible`, `ineligibilityReasons`). |
| `POST` | `/api/v1/internships/:opportunityId/apply` | `student` (verified & eligible) | `multipart/form-data`: `resume` (PDF `<=5MB`), `coverNote?` | Enforces eligibility engine + `%PDF-` magic-byte check; stores in private `student-resumes` bucket. |
| `GET` / `POST` | `/api/v1/placements` | Authenticated (`GET`); `partner`, `platform_admin`, `super_admin` (`POST`) | Same as `/api/v1/internships` | `GET` computes live student eligibility for pan-India or campus-scoped drives. |
| `POST` | `/api/v1/placements/:opportunityId/apply` | `student` (verified & eligible) | `multipart/form-data`: `resume` (PDF `<=5MB`), `coverNote?` | Enforces eligibility engine + `%PDF-` magic-byte check; stores in private `student-resumes` bucket. |
| `GET` | `/api/v1/partner/opportunities/:opportunityId/applications` | `partner` (owner), `platform_admin`, `super_admin` | None | Enforces `opportunity.partnerId === actor.userId`. |
| `PATCH` | `/api/v1/partner/applications/:applicationId/status` | `partner` (owner), `platform_admin`, `super_admin` | `status` (`shortlisted` \| `interviewing` \| `offered` \| `rejected`), `partnerNotes?` | Enforces partner ownership and writes `audit_logs`. |
| `GET` | `/api/v1/college-admin/placements/summary` | `college_admin` (partner), `platform_admin`, `super_admin` | Query: `collegeId?` | `college_admin` strictly scoped to `actor.partnerCollegeId`. |

---

## 7. Certificates & Public Verification (`/api/v1/certificates/*`)

| Method | Path | Allowed Roles | Request Schema Fields | Response & Security Checks |
| :--- | :--- | :--- | :--- | :--- |
| `GET` | `/api/v1/certificates/me` | Authenticated | None | Lists certificates owned by `actor.userId`. |
| `POST` | `/api/v1/certificates/issue` | `student` (self), `instructor` (owner), `platform_admin`, `super_admin` | `courseId`, `studentId?` | Verifies 100% completion + student verification gate; idempotently issues certificate with high-entropy `verificationCode`. |
| `PATCH` | `/api/v1/certificates/:certificateId/revoke` | `platform_admin`, `super_admin` | `reason` | Revokes certificate with mandatory reason and writes `audit_logs`. |
| `GET` | `/api/v1/certificates/verify/:code` | Public | Path: `code` | Rate-limited. Returns **only** non-sensitive verification facts (`certificateNumber`, `status`, `courseTitle`, `studentName`, `issuedAt`, `revokedAt`). |

---

## 8. Payments & Razorpay Webhooks (`/api/v1/payments/*`, `/api/v1/webhooks/razorpay`)

| Method | Path | Allowed Roles | Request Schema Fields | Response & Security Checks |
| :--- | :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/payments/orders` | `student` | `courseId` (UUID), `idempotencyKey` (8–128 chars) | Derives `amountPaise` server-side from `courses.pricePaise`; checks published status, verification gate, and enrollment. Uses two-phase DB reservation (`reserve_payment_order` → Razorpay `POST /v1/orders` → `finalize_payment_order_reservation`) with deterministic 35-char `receipt` and `GET /v1/orders?receipt=...` recovery. Returns stored order plus public checkout fields (`keyId`, `courseTitle`, `prefill`). Status codes: `201`, `400`, `401`, `403`, `404`, `409` (enrolled/conflict/in-progress/recovery), `502` (definite gateway rejection), `503` (unknown/unconfigured). |
| `POST` | `/api/v1/payments/verify` | `student` | `gatewayOrderId` (`/^order_[A-Za-z0-9]+$/`), `gatewayPaymentId` (`/^pay_[A-Za-z0-9]+$/`), `razorpaySignature` (64-char hex) | Verifies order ownership (`403` foreign, `404` missing) and HMAC-SHA256(`serverOrder.gatewayOrderId + "\|" + gatewayPaymentId`, `RAZORPAY_KEY_SECRET`) via `timingSafeEqual` (`401` invalid). Returns `{ verified, orderId, gatewayOrderId, gatewayPaymentId, courseId, orderStatus, displayStatus, enrolled, enrollmentStatus }`. Writes `payment.checkout.verified` audit log. **Never** calls settlement RPC or activates enrollment. |
| `GET` | `/api/v1/payments/status` | `student` | Query: `gatewayOrderId` (`/^order_[A-Za-z0-9]+$/`) | Owner-scoped snapshot (`{ orderId, gatewayOrderId, courseId, amountPaise, currency, orderStatus, displayStatus, enrolled, enrollmentStatus, canRetry, checkedAt }`). Unknown and foreign orders both return `404`. Used for bounded client polling after checkout. |
| `GET` | `/api/v1/payments/me` | Authenticated | None | Lists authenticated student's `payment_orders`. |
| `POST` | `/api/v1/webhooks/razorpay` | Razorpay (Signature) | Raw JSON webhook body (`request.text()`) | Verifies `X-Razorpay-Signature` HMAC-SHA256 via `timingSafeEqual` before parsing. Validates `payment.captured`/`payment.failed` payloads (payment id, integer amount in paise, currency) and delegates to the single atomic PostgreSQL RPC `process_razorpay_payment_webhook` (row lock, idempotency, exact amount/currency check, transaction + order + enrollment in one transaction, and durable reconciliation capture for distinct second captures on paid orders). See §8.1. |

### 8.1 Razorpay Webhook Processing Contract (BUG-017 / P1-T01-C1)

- **Supported events:** `payment.captured`, `payment.failed`. Other events return `200` with `{ "processed": false, "alreadyProcessed": false, "eventType": "<event>" }` without database writes.
- **Success responses:** `{ "processed": true, "alreadyProcessed": false|true, "eventType": "<event>" }`.
  - `alreadyProcessed: true` is returned for genuine duplicate deliveries (same `webhook_event_id` or same `gateway_payment_id` matching the stored transaction) and for repeated delivery of a reconciliation-required capture; these are acknowledged idempotently without duplicate ledger rows, enrollment changes, or audit entries.
  - A **distinct** captured payment (new `gateway_payment_id` and event id) against an already-`paid` order is durably recorded in `payment_transactions` as a reconciliation-required capture (`raw_event_summary.reconciliationRequired = true`) and returns `200` with `processed: true, alreadyProcessed: false`. The order remains `paid`, the existing enrollment and learning progress are untouched, and **no automatic refund** is initiated. The server emits a `[PAYMENT_RECONCILIATION_REQUIRED]` warning and writes one `payment.captured.reconciliation_required` audit log. The RPC result carries `reason` (`distinct_capture_on_paid_order`, or `capture_on_paid_order_without_existing_capture` for a historical paid order with no prior captured ledger row) and `existing_transaction_id` (the first captured transaction, or `null`).
- **Error responses (standard `ApiError` envelope):**
  - `401 UNAUTHORIZED` — invalid/missing `X-Razorpay-Signature` (rejected before JSON parsing or any repository call).
  - `400 VALIDATION_ERROR` — malformed JSON, missing payment reference, non-integer/non-positive/out-of-range amount, or missing/blank currency.
  - `404 NOT_FOUND` — no `payment_orders` row matches the Razorpay `order_id`.
  - `422 UNPROCESSABLE_ENTITY` — `amount` differs from `payment_orders.amount_paise` (including overpayment) or `currency` differs from `payment_orders.currency`. No writes are performed.
  - `409 CONFLICT` — payment data conflicts with an existing ledger row (e.g. same payment id on a different order/status) or the event is invalid for the order state. No writes are performed.
  - `500 INTERNAL_SERVER_ERROR` — atomic settlement failed and was rolled back (e.g. transient database error). The webhook is not acknowledged as processed, so Razorpay retries; the retry is safe because settlement is all-or-nothing.
- **Settlement semantics:** On `payment.captured`, the transaction row (`captured`), order status `paid`, and enrollment activation succeed or roll back together. An existing enrollment (`active`, `completed`, etc.) is never modified or downgraded; `progress_percent`, `completed_at`, and `lesson_progress` are preserved. A distinct capture on an already-`paid` order is recorded as a reconciliation-required ledger row without touching settlement or enrollment. On `payment.failed`, a `failed` ledger row is recorded and the order moves `created -> failed`; an already `paid`/`refunded`/`expired` order is never downgraded. A later valid `payment.captured` on a `failed`/`expired` order is allowed and settles normally; a capture on a `refunded` order returns `409 CONFLICT`.
- **Audit:** `payment.captured.settled` is written only for a newly settled payment (never for duplicates, conflicts, failures, or reconciliation-only captures). `payment.captured.reconciliation_required` is written once when a distinct capture is durably recorded for reconciliation, with order/course, amount, currency, gateway payment id, reconciliation transaction id, existing captured transaction id, and reason in metadata. Repeated deliveries do not create another audit entry.
- **Historical consistency audit:** `tests/db/bug017-reconciliation-audit.sql` is a strictly read-only (`WITH ... SELECT`) diagnostic returning a JSON array of findings (UUIDs and payment metadata only, no PII, no writes) across ten checks covering missing paid orders/captures/enrollments, multiple/reconciliation captures, amount/currency mismatches, lesson-progress course mismatches, and transaction reference mismatches. Run with `psql -X -q -A -t -v ON_ERROR_STOP=1 -f tests/db/bug017-reconciliation-audit.sql "$DATABASE_URL"` (a read-only session is recommended). Findings require separate, manually approved remediation; the script never repairs data.

---

## 9. Community, Notifications, Analytics & Audit Logs

| Method | Path | Allowed Roles | Request Schema Fields | Response & Security Checks |
| :--- | :--- | :--- | :--- | :--- |
| `GET` / `POST` | `/api/v1/community/posts` | Authenticated | `category`, `courseId?`, `title`, `body` (`POST`) | Rate-limited; enforces course enrollment/instructor access when `courseId` is set. |
| `GET` | `/api/v1/community/posts/:postId` | Authenticated | None | Returns post + active replies; hides hidden/deleted content from non-moderators. |
| `POST` | `/api/v1/community/posts/:postId/replies` | Authenticated | `body` | Rate-limited; blocks replies when `isLocked === true`; notifies post author. |
| `PATCH` | `/api/v1/community/posts/:postId/moderate` | `platform_admin`, `super_admin`, owning `instructor` | `action` (`hide`\|`restore`\|`pin`\|`unpin`\|`lock`\|`unlock`) | Writes `audit_logs`. |
| `GET` | `/api/v1/notifications/me` | Authenticated | Query: `unreadOnly?` | Strictly scoped to `recipientId === actor.userId`. |
| `PATCH` | `/api/v1/notifications/read` | Authenticated | `notificationIds?`, `all?` | Marks only caller's notifications as read. |
| `POST` | `/api/v1/admin/notifications/announce` | `college_admin` (partner), `platform_admin`, `super_admin` | `title`, `message`, `actionUrl?`, `targetCollegeId?` | `college_admin` strictly scoped to `actor.partnerCollegeId`. Writes `audit_logs`. |
| `GET` | `/api/v1/analytics/me` | Authenticated | Query: `collegeId?` | Returns role-scoped analytics (`student`, `college_admin`, or `platform`). |
| `GET` | `/api/v1/partner/applications/:applicationId/resume-url` | `partner` (owner), `platform_admin`, `super_admin` | None | Generates 300s signed URL for `student-resumes` after partner ownership check; logs `career.resume.accessed`. |
| `GET` | `/api/v1/admin/audit-logs` | `super_admin`, `platform_admin` | Query: `action?`, `resourceType?`, `page?`, `limit?` | Read-only. `platform_admin` excludes `super_admin` actions; `super_admin` sees all. Never returns secrets or raw PII. |

## Internal notification worker

GET or POST `/api/internal/notifications/process` runs one batch. Server-only bearer CRON_SECRET required. No recipient, payload or batch parameters. HTTP 200 returns claimed, processed, accepted, skipped, retryScheduled and failed counts. Bad authorization returns 401. Unavailable configuration, execution errors and incomplete persistence return 503. All responses disable caching. No enqueue API. See the [runbook](remediation/phase-2/P2-T07-F1-delivery-runbook.md).
