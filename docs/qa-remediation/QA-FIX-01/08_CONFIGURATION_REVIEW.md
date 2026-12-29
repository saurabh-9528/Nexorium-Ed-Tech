# QA-FIX-01 — Configuration & Package Review

- **Security Headers (`next.config.ts`):** `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy`, `Content-Security-Policy-Report-Only` (allowing Razorpay Checkout, Mux HLS, `hls.js` blob workers, Supabase Auth), and HTTPS-only `Strict-Transport-Security: max-age=63072000` (no blind `preload`/`includeSubDomains`).
- **Environment (`.env.example`):** Documented `RESEND_FROM_EMAIL` legacy alias; `.env.local` left untouched.
- **Extraneous Packages (`npm explain`):** `@img/sharp-wasm32@0.35.6` and its `@emnapi/runtime@1.11.3` peer are extraneous leftover optional dependencies; prune via online `npm ci`.
- **Deferred Migrations:** `src/middleware.ts` -> `src/proxy.ts` and `vitest.config.ts` -> `vitest.config.mts` deferred to QA-FIX-02 so auth runtime and `vite-node` CLI scripts remain untouched pending staging verification.
