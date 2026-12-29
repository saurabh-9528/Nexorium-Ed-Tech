# BUG-005 - Supabase Session Cookie Loss During Proxy Redirects

**QA verification date:** 2026-12-27
**Repository branch:** `feat/nexorium-platform-v1`
**Baseline commit:** `5762f86aa436abfc0f74dcd3eb55e84896ca49d2`
**Framework:** Next.js `16.5.3` (Turbopack), `@supabase/ssr` `^0.6.1`
**Scope:** Fix pre-existing cookie propagation loss during redirect responses in `src/proxy.ts` (identified and characterized during BUG-004). Preserve all authentication, authorization, routing, matcher, and session validation contracts. No unrelated files or previous bug fixes modified.

## 1. Executive Summary

BUG-005 is fixed and verified. During BUG-004 migration, a characterization test documented that cookies written by Supabase's `setAll()` callback during `auth.getUser()` were applied only to the recreated `NextResponse.next()` instance and were lost whenever `src/proxy.ts` returned a newly created `NextResponse.redirect()` response.

The smallest maintainable fix is in `src/proxy.ts`: collect every cookie update emitted via `setAll()` in a per-request `Map<string, SupabaseCookie>`, and apply that map to both the recreated `NextResponse.next()` response and every `NextResponse.redirect()` response using the supported `response.cookies.set(name, value, options)` API.

All verification passed:
- `src/__tests__/proxy.test.ts` (34 tests) + `src/__tests__/proxy-cookie-propagation.test.ts` (14 tests) + auth/RBAC suites (24 tests) passed **3 consecutive runs** (`72/72` each).
- Full unit test suite (`npm test`): **396 passed | 74 DB-gated skipped** across 73 test files (63 passed, 10 skipped; `+14` new tests over the 382 baseline).
- `npm run typecheck` passed before and after build.
- `npm run lint` passed.
- `npm run build` passed (62/62 static pages, `ƒ Proxy (Middleware)`, zero middleware deprecation warnings).
- `npm run fixtures:hls:verify` passed.
- `npm run test:e2e:hls` passed (**5/5**).
- `npm run test:e2e -- --workers=2` passed (**57/57**).
- `git diff --check` clean.

**Verdict:** `FIXED AND VERIFIED`

## 2. Original Problem

In the pre-fix BUG-004 implementation of `src/proxy.ts`:
- `setAll()` mutated `request.cookies` and recreated `response = NextResponse.next({ request: { headers: request.headers } })`, applying updated cookies to that `response`.
- When returning a redirect for anonymous protected routes (`/dashboard*` -> `/login?next=<encoded>`) or authenticated auth pages (`/login`, `/register`, `/forgot-password` -> `/dashboard`), the function returned a brand-new `NextResponse.redirect(...)` without copying the cookies set during `auth.getUser()`.
- Consequently, refreshed session cookies and expired-cookie deletion instructions (`Max-Age=0` / past `Expires`) were silently dropped on redirects.

## 3. Severity and Impact

- **Severity:** High (authentication/session integrity).
- **Impact:**
  - Authenticated users hitting `/login`, `/register`, or `/forgot-password` during a token refresh could be redirected to `/dashboard` without receiving the rotated Supabase auth cookies, risking premature logout or failed downstream session validation.
  - Anonymous users hitting protected `/dashboard*` routes with expired/invalid cookies could be redirected to `/login` without receiving `Set-Cookie` clearing headers, leaving stale cookies in the browser.

## 4. Root Cause

`NextResponse.redirect(url)` creates a fresh `NextResponse` instance with empty response cookies. Because `src/proxy.ts` only wrote `setAll()` updates onto the mutable `response` variable holding `NextResponse.next(...)` and returned `NextResponse.redirect(...)` directly without applying those updates, every cookie mutation performed during `auth.getUser()` was discarded on redirect paths.

## 5. Official Documentation References

- Supabase SSR Next.js Guide: `https://supabase.com/docs/guides/auth/server-side/nextjs`
- Next.js `NextResponse` API Reference: `https://nextjs.org/docs/app/api-reference/functions/next-response`
- Next.js `proxy.ts` File Convention: `https://nextjs.org/docs/app/api-reference/file-conventions/proxy`
- Installed package references inspected:
  - `node_modules/@supabase/ssr/dist/module/createServerClient.js`
  - `node_modules/next/dist/docs/app/api-reference/file-conventions/proxy.md`

Key contract confirmed:
- Use `request.cookies.set(name, value)` so downstream rendering sees refreshed cookies.
- Use `response.cookies.set(name, value, options)` on whichever `NextResponse` instance is actually returned (including `NextResponse.redirect()`).
- Each cookie is serialized as a separate `Set-Cookie` header (never combined into a single comma-separated string).
- `NextResponse.cookies` stores cookies keyed by cookie `name`.

## 6. Pre-Fix Reproduction

Pre-fix behavior was documented and characterized in `docs/qa/BUG-004-NEXTJS-PROXY-MIGRATION.md` (Section 12) and the prior characterization test in `src/__tests__/proxy.test.ts`:
- Anonymous `/dashboard` with `setAll()` clearing `sb-access-token` (`Max-Age=0`) returned 307 to `/login?next=%2Fdashboard` with no `Set-Cookie` header on the redirect response.
- Authenticated `/login` with `setAll()` refreshing `sb-access-token` returned 307 to `/dashboard` with no `Set-Cookie` header on the redirect response.

All eight requested cases (A-H) are now verified in the post-fix regression suites:
- CASE A: Anonymous protected route redirect with expired cookie clearing (`Max-Age=0` & past `Expires`).
- CASE B: Authenticated `/login` redirect with refreshed cookie.
- CASE C: Authenticated `/register` redirect with refreshed cookie.
- CASE D: Authenticated `/forgot-password` redirect with refreshed cookie.
- CASE E: Multiple authentication cookie updates and chunked cookies (`.0`, `.1`, `-code-verifier`) in a single request and across repeated `setAll()` calls.
- CASE F: Session cookie deletion via `Max-Age=0` and past `Expires` with empty value.
- CASE G: Normal non-redirect response with refreshed cookies and forwarded `x-middleware-request-cookie`.
- CASE H: Redirect response without any cookie updates emits zero `Set-Cookie` headers.

## 7. Implementation Strategy

The minimal fix in `src/proxy.ts`:
1. Defines `interface SupabaseCookie { name: string; value: string; options: CookieOptions }`.
2. Adds helper `applyCookiesToResponse(response: NextResponse, cookies: ReadonlyMap<string, SupabaseCookie>): NextResponse` that iterates over `cookies.values()` and calls `response.cookies.set(name, value, options)`.
3. Tracks all cookie updates for the current request in `const supabaseCookies = new Map<string, SupabaseCookie>()`.
4. Inside `setAll(cookiesToSet)`:
   - Updates `request.cookies.set(name, value)`.
   - Stores each cookie in `supabaseCookies.set(cookie.name, cookie)` (latest update wins per cookie name, matching `NextResponse.cookies` semantics).
   - Recreates `response = NextResponse.next({ request: { headers: request.headers } })`.
   - Calls `applyCookiesToResponse(response, supabaseCookies)`.
5. Wraps both redirect return paths:
   - `return applyCookiesToResponse(NextResponse.redirect(loginUrl), supabaseCookies);`
   - `return applyCookiesToResponse(NextResponse.redirect(new URL("/dashboard", request.url)), supabaseCookies);`

No request or response headers are blindly copied. Only cookie updates emitted by Supabase `setAll()` are applied via `response.cookies.set()`.

## 8. Files Modified / Created

| File | Action | Purpose |
|---|---|---|
| `src/proxy.ts` | Modified (from BUG-004 baseline) | Track `supabaseCookies` and apply them via `applyCookiesToResponse()` on both pass-through and redirect responses |
| `src/__tests__/proxy.test.ts` | Modified | Updated BUG-004 characterization test to assert cookie propagation on redirects instead of cookie loss |
| `src/__tests__/proxy-cookie-propagation.test.ts` | Created | 14 focused BUG-005 regression tests covering redirects, deletion, attributes, chunking, multiple `setAll()` batches, pass-through, no-op redirects, and zero external fetch calls |
| `docs/qa/BUG-005-REDIRECT-COOKIE-PROPAGATION.md` | Created | This QA report |

## 9. Cookie Propagation Behavior

- Refreshed cookies are applied to both `request.cookies` (forwarded downstream in `x-middleware-request-cookie`) and the returned `NextResponse` (`Set-Cookie`).
- Redirect responses preserve all cookies emitted during `auth.getUser()`.
- Multiple `Set-Cookie` headers are emitted separately via `response.headers.getSetCookie()`, never folded into one header.
- Redirects with no `setAll()` invocations emit no `Set-Cookie` headers.
- Existing `config.matcher`, missing-env early return, and `supabase.auth.getUser()` validation are unchanged.

## 10. Cookie Attribute Verification

Verified in `src/__tests__/proxy-cookie-propagation.test.ts` and `src/__tests__/proxy.test.ts`:
- `Name` and `Value` (including empty string `""` for deletion): preserved.
- `Path`: preserved (e.g., `/`, `/dashboard`, `/auth`).
- `Domain`: preserved (e.g., `synthetic.nexorium.test`).
- `HttpOnly`: preserved.
- `Secure`: preserved.
- `SameSite`: preserved (`lax`, `strict`, `none`).
- `Max-Age`: preserved (e.g., `3600`, `1800`, `86400`, `0`).
- `Expires`: preserved (`Wed, 01 Jan 2020 00:00:00 GMT`, `Fri, 08 Jan 2027 00:00:00 GMT`).
- `Partitioned` and `Priority`: preserved (`Partitioned`, `Priority=high`).
- `Max-Age` omitted when only `Expires` is supplied.

## 11. Redirect Verification Matrix

| Request Route | Auth State | Supabase Cookie Update | Expected Final Cookies | Pre-Fix | Post-Fix | Redirect Destination | Status | Result |
|---|---|---|---|---|---|---|---|---|
| `/dashboard` | Anonymous | `sb-synthetic-access=""` (`Max-Age=0`), `sb-synthetic-refresh=""` (past `Expires`) | Both deletion cookies | Missing | Both present | `/login?next=%2Fdashboard` | 307 | PASS |
| `/dashboard/profile` | Anonymous | Expired deletion pair | Both deletion cookies | Missing | Both present | `/login?next=%2Fdashboard%2Fprofile` | 307 | PASS |
| `/dashboard/courses` | Anonymous | Expired deletion pair | Both deletion cookies | Missing | Both present | `/login?next=%2Fdashboard%2Fcourses` | 307 | PASS |
| `/dashboard/onboarding` | Anonymous | Expired deletion pair | Both deletion cookies | Missing | Both present | `/login?next=%2Fdashboard%2Fonboarding` | 307 | PASS |
| `/dashboard/admin/verifications` | Anonymous | Expired deletion pair | Both deletion cookies | Missing | Both present | `/login?next=%2Fdashboard%2Fadmin%2Fverifications` | 307 | PASS |
| `/login` | Authenticated | `sb-synthetic-login="refreshed-synthetic"` (`Max-Age=3600`) | Refreshed cookie | Missing | Present | `/dashboard` | 307 | PASS |
| `/register` | Authenticated | `sb-synthetic-register="refreshed-synthetic"` (`Max-Age=3600`) | Refreshed cookie | Missing | Present | `/dashboard` | 307 | PASS |
| `/forgot-password` | Authenticated | `sb-synthetic-recovery="refreshed-synthetic"` (`Max-Age=3600`) | Refreshed cookie | Missing | Present | `/dashboard` | 307 | PASS |
| `/login` | Authenticated | Chunked `.0`, `.1`, `-code-verifier` | 3 separate `Set-Cookie` headers | Missing | All 3 present | `/dashboard` | 307 | PASS |
| `/forgot-password` | Authenticated | 2x `setAll()` overlapping batches | Latest merged values (3 cookies) | Missing | All 3 merged | `/dashboard` | 307 | PASS |
| `/dashboard` | Authenticated | 2x `setAll()` overlapping batches | Latest merged values + forwarded req cookies | Present | Present | None (pass-through) | 200 | PASS |
| `/dashboard` | Anonymous | None | None | None | None | `/login?next=%2Fdashboard` | 307 | PASS |
| `/login` | Authenticated | None | None | None | None | `/dashboard` | 307 | PASS |

## 12. Session Refresh Verification

- `supabase.auth.getUser()` remains the sole validation call in `src/proxy.ts` (`getSession()` is never called).
- Synthetic refreshed tokens propagate to `request.cookies`, `x-middleware-request-cookie`, `response.cookies`, and `Set-Cookie`.
- Multiple `setAll()` batches merge cleanly with latest value winning per cookie name.
- No external network requests occurred during unit/mocked verification (`fetch` spy uncalled).

## 13. Regression Test Results

- **3 consecutive runs** (`src/__tests__/proxy.test.ts`, `src/__tests__/proxy-cookie-propagation.test.ts`, `src/modules/auth/__tests__/`, `src/tests/security/rbac-and-isolation.test.ts`):
  - Run 1: 7/7 files, **72/72 passed** (5.58s)
  - Run 2: 7/7 files, **72/72 passed** (3.68s)
  - Run 3: 7/7 files, **72/72 passed** (3.76s)
- **Full unit suite (`npm test`)**: 63 passed | 10 skipped (73 files), **396 passed | 74 skipped (470 tests)** (20.44s).
- **BUG-001 SEO & BUG-003 HLS fixture suites**: 4/4 files, **51/51 passed** (2.25s).
- **BUG-002 regression suite (`src/tests/regression/`)**: 1/1 file, **4/4 passed** (1.89s).
- **Dashboard roles & API status contracts**: 2/2 files, **11/11 passed** (1.30s).
- **HLS fixture verify (`npm run fixtures:hls:verify`)**: Exit 0 (valid 640x360 and 1280x720 h264/aac + EN/HI VTT captions).
- **HLS E2E (`npm run test:e2e:hls`)**: **5/5 passed** (26.6s).
- **Full Playwright E2E (`npm run test:e2e -- --workers=2`)**: **57/57 passed** (1.1m).
- **TypeScript (`npm run typecheck`)**: Exit 0 before and after build.
- **ESLint (`npm run lint`)**: Exit 0.
- **Production build (`npm run build`)**: Exit 0, 62/62 static pages, `ƒ Proxy (Middleware)`, zero middleware deprecation warnings.
- **Whitespace check (`git diff --check`)**: Exit 0.

## 14. Browser Verification

- **Verified (Playwright E2E against production build, unauthenticated/mocked env):** 57/57 tests passed, including `public-and-auth-flows.spec.ts` (public SEO pages, anonymous dashboard redirects with `next` parameter, protected API 401s, invalid auth payload 400s, safe certificate verify route).
- **NOT EXECUTED (Real local Supabase authenticated session):** No live disposable Supabase Auth instance or real credentials exist in this environment; real login/session refresh/reload/logout browser flows against live Supabase Auth are explicitly marked `NOT EXECUTED`.
- **NOT EXECUTED (PostgreSQL DB suites):** 74 DB-gated unit tests remain skipped because no isolated disposable PostgreSQL database is running in this environment.

## 15. Before-and-After Comparison

| Metric | BUG-004 Baseline | BUG-005 Post-Fix |
|---|---|---|
| Cookies on anonymous protected redirect | Lost (documented in characterization test) | Preserved with all attributes |
| Cookies on authenticated auth-page redirect | Lost (documented in characterization test) | Preserved with all attributes |
| Proxy test files | 1 (`proxy.test.ts`, 34 tests) | 2 (`proxy.test.ts` 34 + `proxy-cookie-propagation.test.ts` 14 = 48 tests) |
| Full unit tests | 382 passed / 74 skipped | **396 passed / 74 skipped** |
| Playwright E2E | 57 passed | **57 passed** |
| HLS E2E | 5 passed | **5 passed** |
| Typecheck / Lint / Build | Pass | Pass |

## 16. Production Behavior Impact

- Only redirect responses when Supabase emits `setAll()` cookie updates change behavior: those cookies now reach the client instead of being dropped.
- Normal pass-through responses, redirect targets, redirect status codes (307), matcher rules, role checks, and unauthenticated flows remain identical.
- No new dependencies, no performance regressions, and no test-only bypasses were introduced.

## 17. Remaining Limitations

- Real Supabase-authenticated browser E2E verification (`NOT EXECUTED` — no disposable live Supabase Auth server in this environment).
- 74 PostgreSQL DB-gated tests remain skipped (`NOT EXECUTED` — no disposable PostgreSQL instance available).
- `supabaseCookies` is keyed by `cookie.name`, which matches `NextResponse.cookies` (`ResponseCookies`) semantics where setting the same cookie name replaces the prior entry.
- Pre-existing Vitest CJS/ESM config loader warning in `vitest.config.ts` remains unrelated and deferred.

## 18. Final Verdict

**Verdict:** `FIXED AND VERIFIED`

Strict stop condition observed: no commit, push, deploy, PR, or BUG-006 work was performed.
