# 04 — BUG-001 Razorpay Checkout Regression Audit

- **Status:** **PASS (Local, Mocked Gateway)** — External Razorpay test-mode verification pending.
- **Evidence:** `razorpay-checkout.test.ts` (**30/30**), `payments.checkout.service.test.ts` (**21/21**), `course-detail-checkout-ui.test.tsx` (**5/5**), `paid-checkout.spec.ts` (**5/5** responsive viewports).

## Key Verified Controls
- **No frontend enrollment activation:** `POST /api/v1/payments/verify` verifies HMAC-SHA256 against server-stored `gateway_order_id` and order owner, writes `payment.checkout.verified` audit, and **never** calls `processWebhookEvent` or activates enrollment.
- **Script management:** Deduplicates concurrent loads, supports timeout + cleanup + retry, SSR-safe (`loadRazorpayCheckoutScript`).
- **Status polling:** Bounded polling on `GET /api/v1/payments/status` (owner-scoped; foreign orders return `404`), stops on terminal status or unmount (`dispose()`), resumes pending order from `sessionStorage` after refresh.
- **Free enrollment & eligibility gates:** Preserved in `CourseDetailView` and `course-detail-checkout-ui.test.tsx`.
- **Mocked vs. Live boundary:** Real Razorpay hosted `checkout.js` transaction and staging webhook delivery remain **EXTERNAL VERIFICATION PENDING**.
