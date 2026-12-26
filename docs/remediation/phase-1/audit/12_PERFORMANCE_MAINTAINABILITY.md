# 12 — Performance & Maintainability Review

## Measured / Verified Positive Controls
- **Bounded polling:** `CheckoutController` polls `GET /api/v1/payments/status` with `2s` interval and `30s` deadline; stops on terminal status or `dispose()`.
- **No DB locks across external HTTP:** `reserve_payment_order` commits immediately before Razorpay `POST /v1/orders`.
- **Single script injection:** `loadRazorpayCheckoutScript` deduplicates concurrent loads and cleans up failed/timed-out `<script>` elements.
- **Zero new dependencies:** Both checkout and signed Mux playback use existing project dependencies and Node.js standard library `node:crypto`.
- **On-demand playback URLs:** Protected lessons no longer fetch/sign URLs during SSR syllabus renders.
- **Clean timer/abort cleanup:** `LessonVideoPlayer` aborts in-flight fetches and clears expiry timers on unmount.

## Source-Level Maintainability Notes (Non-Blocking)
- `src/modules/payments/services/payments.service.ts` keeps a legacy repository fallback branch inside `createCoursePaymentOrder` for older mocked unit tests; consider consolidating test mocks onto `reserveOrder` in a future refactor.
- `debug.log` untracked file remains at repo root (pre-existing).
