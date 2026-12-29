# Phase 03 - Password Recovery and Reset

- **Static & Unit Review (Category B/D — `PASS`):** `requestPasswordRecovery` intentionally ignores whether the email exists (anti-enumeration), passes `${NEXT_PUBLIC_APP_URL}/auth/callback?next=/reset-password`, and enforces rate limiting (`5` requests / `300s`). `POST /api/v1/auth/update-password` requires `requireAuth()` and validates via `updatePasswordSchema`.
- **Browser Rendering (Category C — `PASS`):** `/forgot-password` and `/reset-password` return HTTP `200` with zero overflow/errors across all 10 viewports (320–1920px).
- **Live Recovery Email & Password Update (Category E — `BLOCKED`):** Requires local Supabase Auth + Mailpit email capture (unavailable locally).
