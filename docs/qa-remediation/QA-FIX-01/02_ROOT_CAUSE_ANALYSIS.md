# QA-FIX-01 — Root Cause Analysis

Detailed root causes confirmed directly from source inspection and reproduction:
- **QA-BUG-001:** `next.config.ts` omitted `headers()`.
- **QA-BUG-002:** `LoginForm.tsx:50` hardcoded `router.push("/dashboard")` ignoring `?next=`.
- **QA-BUG-003/004:** `AuthLayout` and 4 public views used `<div>` instead of `<main id="main-content">`; `CardTitle` defaulted to `<h2>` on auth pages with no `<h1>`; `AlertTitle` rendered `<h5>`, causing heading skips on catalog/colleges/careers.
- **QA-BUG-005:** `courses.db.test.ts:172` spawns multiple `psql.exe` subprocesses under Windows CPU contention against Vitest's default `5000ms` timeout.
- **QA-BUG-006:** Alias route `/certificates/verify/[code]` lacked `generateMetadata()`.
- **QA-BUG-007:** `robots.ts` omitted `/verify-email`; 5 auth pages inherited homepage metadata without `noindex`.
- **QA-BUG-008/009/010:** Documentation/comment drift after Next 16/Zod 4/Vitest 5 upgrade and `RESEND_FROM_EMAIL` alias omission in `.env.example`.
- **QA-BUG-011:** `@img/sharp-wasm32` / `@emnapi/runtime` are leftover optional extraneous packages confirmed via `npm explain`; `middleware.ts` -> `proxy.ts` and `vitest.config.ts` warnings are forward-compat deprecations.
- **QA-BUG-012:** `LoginForm.tsx` retained legacy Slate classes; `notifications:process` points to a local isolated test harness (`tests/db/process-notifications.ts`).
- **QA-BUG-013:** `UpstashRateLimiter` instantiated `new Ratelimit` per call; `InMemoryRateLimiter` had no lazy expiry eviction or capacity cap.
