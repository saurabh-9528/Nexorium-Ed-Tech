# QA-FIX-02 — Remaining Requirements

1. Provision staging Supabase project with 6 synthetic role accounts for real authenticated browser screenshots.
2. Enforce CSP after staging Report-Only validation (`QA-BUG-001`).
3. Run online `npm ci` to prune extraneous `@img/sharp-wasm32` / `@emnapi/runtime` and run `DEP-AUDIT-1` (`QA-BUG-011`).
4. Address `QA-BUG-017` silent catch observability when touching dashboard loaders.
