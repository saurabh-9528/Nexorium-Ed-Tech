# Phase 01 - Defect Register

No new **Critical**, **High**, **Medium**, or **Low** product defects were discovered during Phase 01.

| Issue ID | Severity | Type | Description | Status / Disposition |
|---|---|---|---|---|
| `P1-INFO-01` | Informational | Design observation | `src/proxy.ts` keys `supabaseCookies` by `cookie.name`, matching `NextResponse.cookies` (`ResponseCookies`). Identical cookie names with distinct `path`/`domain` scopes are not used by Supabase SSR or this app. | No action required |
| `P1-ENV-01` | Informational | Environmental | Online `npm ci` cannot reach `registry.npmjs.org` in the offline sandbox; `npm ci --offline` succeeded cleanly with 418 packages / 0 vulnerabilities. | Verify online in GitHub Actions CI |
| `P1-ENV-02` | Informational | Environmental | `npm warn deprecated eslint@9.39.5` emitted by `npm ci --offline`. Pre-existing dependency version warning, unrelated to BUG-001..006. | Track under routine dependency upgrades |
| `P1-PHASE2-01` | Informational | Scope boundary | 74 PostgreSQL-backed Vitest tests remain skipped pending Phase 02 isolated disposable PostgreSQL environment. | Scheduled for Phase 02 |
| `P1-PHASE2-02` | Informational | Scope boundary | Live Supabase-authenticated browser session refresh/logout flow was not executed (mocked SSR unit tests passed). | Verify in staging / disposable Supabase |
