# QA-FIX-01 — Remaining Issues & External Gates

1. Enforce CSP (`Content-Security-Policy`) after staging validation of Report-Only logs (`QA-BUG-001`).
2. Online `npm ci` to prune extraneous `@img/sharp-wasm32` & `@emnapi/runtime` and run `DEP-AUDIT-1` (`QA-BUG-011`).
3. Plan `middleware.ts -> proxy.ts` and `vitest.config.ts -> vitest.config.mts` migration (`QA-BUG-011`).
4. Optional rename/relocation of local `notifications:process` test harness (`QA-BUG-012`).
5. External provider gates: `EXT-RZP-1/2`, `EXT-MUX-1/2`, `EXT-DB-1/2`, `EXT-PROD-1`, `RESEND_API_KEY`, `TRUSTED_PROXY_PROVIDER`, `CRON_SECRET`, `BUG-015`, `P1-T01-CI`, and 7 founder policy decisions.
