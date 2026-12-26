# 07 — Cross-Module Integration Audit

| Step | Component / API / Service | Status | Notes |
| :--- | :--- | :--- | :--- |
| 1. Registration / Auth | `auth-guard.service.ts`, `/api/v1/auth/*` | VERIFIED (unit + E2E smoke) | Unauthenticated protected routes return `401`; dashboard redirects to `/login`. |
| 2. College Verification | `students.service.ts`, `student_profiles` | VERIFIED (unit) | Gated paid courses enforce `verification_status === "verified"`. |
| 3. Course Discovery & Eligibility | `courses.service.ts`, `CourseDetailView.tsx` | VERIFIED (unit + SSR UI) | Missing Mux config no longer breaks course detail pages. |
| 4. Order Creation | `POST /api/v1/payments/orders`, `reserve_payment_order` | VERIFIED (DB + service concurrency) | Two-phase DB reservation + deterministic `receipt`. |
| 5. Checkout | `PaidCourseCheckout.tsx`, `razorpay-checkout.ts` | VERIFIED (unit + mocked E2E) | Real Razorpay hosted modal pending external verification. |
| 6. Verification | `POST /api/v1/payments/verify` | VERIFIED (unit) | HMAC-SHA256 check only; never activates enrollment. |
| 7. Webhook Settlement | `POST /api/v1/webhooks/razorpay`, `process_razorpay_payment_webhook` | VERIFIED (27 DB tests) | Atomic ledger + order + enrollment; staging delivery pending. |
| 8. Status Sync | `GET /api/v1/payments/status` | VERIFIED (unit + mocked E2E) | Owner-scoped bounded polling + refresh resume. |
| 9. My Learning & Protected Playback | `MyLearningWorkspace.tsx`, `LessonVideoPlayer.tsx`, `/api/v1/courses/[courseId]/lessons/[lessonId]/playback` | VERIFIED (unit + mocked E2E) | On-demand signed playback + `Mark Complete` preserved. |

*Limitation:* Full live end-to-end journey against real Supabase + real Razorpay test mode + real Mux signed assets has not been executed locally and requires staging verification.
