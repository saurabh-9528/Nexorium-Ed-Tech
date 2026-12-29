# Phase 01 - Six-Bug Regression Matrix

| Bug ID | Title | QA Report Present | Fix Files Present | Targeted Tests | Result | Regression Detected |
|---|---|---|---|---|---|---|
| BUG-001 | SEO URL environment isolation | Yes (`16,276 B`) | Yes (`metadata.test.ts`, `certificate-share.test.ts`) | 27 SEO tests | **PASS** | None |
| BUG-002 | Supabase unit-test network isolation | Yes (`25,593 B`) | Yes (`notification-isolation.test.ts`, helpers, regression) | 5 + 4 tests across Envs A/B/C/D | **PASS** (`9/9` × 4 envs) | None |
| BUG-003 | Automated HLS fixture generation | Yes (`46,331 B`) | Yes (`scripts/*hls-fixture*`, `hls-fixture.test.ts`, `global-setup.ts`) | 24 unit + 5 HLS E2E + fresh/reuse/corrupt | **PASS** | None |
| BUG-004 | Next.js Middleware to Proxy migration | Yes (`32,398 B`) | Yes (`src/proxy.ts`, no `src/middleware.ts`) | 34 Proxy tests + build marker check | **PASS** (0 deprecation warnings) | None |
| BUG-005 | Redirect cookie propagation | Yes (`15,996 B`) | Yes (`src/proxy.ts` `applyCookiesToResponse`) | 14 cookie propagation tests + updated Proxy test | **PASS** (mocked SSR) | None |
| BUG-006 | Vitest ESM configuration migration | Yes (`10,962 B`) | Yes (`vitest.config.mts`, no `vitest.config.ts`, `package.json`) | 73 files / 470 tests, native/explicit/`vite-node` | **PASS** (0 ESM/CJS warnings) | None |

## BUG-005 Name-Keyed Cookie Map Assessment

`src/proxy.ts` stores cookies in `Map<string, SupabaseCookie>` keyed by `cookie.name`. This matches `NextResponse.cookies` (`ResponseCookies`), which is also keyed by cookie `name` alone. The application does not issue duplicate cookie names with differing `path`/`domain` scopes via Supabase SSR (Supabase chunks large tokens using distinct names `.0`, `.1`, etc.). Classified as **Informational** — no defect under the application contract.
