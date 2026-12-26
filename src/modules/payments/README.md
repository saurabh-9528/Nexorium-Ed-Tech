# Payments Module

- **Purpose:** Paid course checkout via Razorpay Standard Checkout, server-side signature verification, concurrent order reservation/recovery (`BUG-007`), and atomic PostgreSQL webhook settlement (`BUG-017` + reconciliation hardening).
- **Roles:** Verified `student` (create/verify/poll own order), Razorpay webhook (HMAC-verified).
- **API Routes:** `/api/v1/payments/orders`, `/api/v1/payments/verify`, `/api/v1/payments/status`, `/api/v1/payments/me`, `/api/v1/webhooks/razorpay`.
- **Tests:** `payments.service.test.ts`, `payments.checkout.service.test.ts`, `razorpay-checkout.test.ts`, `bug007-gaps.test.ts`, `payments.settlement.db.test.ts`, `payments.order-coordination*.test.ts`.
