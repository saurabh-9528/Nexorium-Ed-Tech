# BUG-001 — SEO and Certificate URL Environment Mismatch

**Date:** 2026-12-27 | **Branch / HEAD:** `feat/nexorium-platform-v1` @ `5762f86aa436abfc0f74dcd3eb55e84896ca49d2`
**Priority:** HIGH | **Status:** FIXED AND VERIFIED

## 1. Executive Summary

The four failing SEO and certificate URL tests were caused by **test defects, not application defects**. The tests asserted the production URL `https://nexorium.in` unconditionally, while the application correctly derives URLs from `NEXT_PUBLIC_APP_URL` (with a production fallback). Because the CI `quality-and-build` job exports `NEXT_PUBLIC_APP_URL=http://localhost:3000`, those assertions failed whenever the ambient environment differed from production.

The fix makes the affected suites deterministic with `vi.stubEnv()` / `vi.unstubAllEnvs()`, adds explicit regression coverage for the full URL configuration matrix, and adds environment-isolation tests. **No application source code, CI variables, or unrelated tests were modified.**

## 2. Bug Description

- **Bug ID:** BUG-001
- **Title:** SEO and Certificate URL Environment Mismatch
- **Symptom:** 4 of 5 tests in `src/shared/lib/seo/__tests__/metadata.test.ts` and `src/shared/lib/seo/__tests__/certificate-share.test.ts` failed when `NEXT_PUBLIC_APP_URL` was set to CI's `http://localhost:3000` (or any non-production custom domain). Expected `https://nexorium.in/...`; received `http://localhost:3000/...`.
- **Failing tests (before fix):**
  1. `certificates/lib/share > builds canonical public verification URL`
  2. `certificates/lib/share > builds official LinkedIn Add-to-Profile URL with certification parameters`
  3. `certificates/lib/share > builds X, WhatsApp, LinkedIn share URLs and safe embed badge`
  4. `seo/metadata: buildPageMetadata > generates canonical URL, Open Graph, Twitter cards, and indexable robots by default`

## 3. Severity and Priority

- **Severity:** High (CI quality gate failure; no production runtime defect identified)
- **Priority:** HIGH (as assigned)
- **User impact:** None in production behavior. Production continues to use the configured `NEXT_PUBLIC_APP_URL`, falling back to `https://nexorium.in` when unset/blank.

## 4. Root Cause Analysis

### Confirmed root cause

Hardcoded test expectations combined with missing test-environment isolation:

- `src/shared/lib/seo/seo.config.ts:25-31` — `getCanonicalBaseUrl()` reads `process.env.NEXT_PUBLIC_APP_URL?.trim()` at call time, returns `https://nexorium.in` when missing/empty/whitespace, and strips trailing slashes.
- `src/shared/lib/seo/seo.config.ts:33-37` — `buildCanonicalUrl()` joins the resolved base with a normalized path.
- `src/shared/lib/seo/metadata.ts:17`, `26-28`, `32-35`, `52-58` — canonical, Open Graph `url`, and Twitter metadata use `buildCanonicalUrl()`; `ogImageUrl` is passed through unchanged.
- `src/modules/certificates/lib/share.ts:10-12`, `25`, `37`, `48-57` — verification URL, LinkedIn Add-to-Profile `certUrl`, LinkedIn/X/WhatsApp share URLs, and embed badge HTML all derive from `buildCanonicalUrl()`.
- `.github/workflows/ci.yml:19-23` sets `NEXT_PUBLIC_APP_URL=http://localhost:3000` for the `quality-and-build` job and runs `npm test` at line 33.
- Original tests (`metadata.test.ts:13-19`, `certificate-share.test.ts:17-19`, `34-36`, `43`) hardcoded `https://nexorium.in/...` and never stubbed `NEXT_PUBLIC_APP_URL`, so they inherited the CI/host environment.

### Investigated hypotheses and findings

| Hypothesis | Finding |
| --- | --- |
| Hardcoded test expectations | **Yes — primary cause.** Tests asserted production URL regardless of configured environment. |
| Environment variable dependency | **Expected application behavior.** Implementation intentionally respects `NEXT_PUBLIC_APP_URL`; tests did not control it. |
| Missing test environment isolation | **Yes — primary cause.** No `vi.stubEnv` / `vi.unstubAllEnvs` in either suite. |
| Module-level environment caching | **No.** `getCanonicalBaseUrl()` reads `process.env` on every call; stubbing works per test. `env.ts` caching is unrelated to these code paths. |
| Incorrect URL normalization | **No.** Trailing slashes are stripped, surrounding whitespace trimmed, and empty/whitespace falls back to production. |
| Incorrect canonical URL generation | **No.** `buildCanonicalUrl()` correctly preserves root, leading-slash, and nested paths. |
| Shared environment state between tests | **No suite-created leakage found.** Tests did not mutate env; they inherited ambient CI env. Cleanup is now enforced after every test. |
| CI configuration | **Not a defect.** CI setting localhost is legitimate; changing it to hide failures was explicitly out of scope and was not done. |

**Classification:** Test defect (determinism/isolation). Application implementation is correct and was left unchanged.

## 5. Reproduction Steps

1. From repository root with dependencies installed, run the two original suites:
   ```powershell
   npx vitest run src/shared/lib/seo/__tests__/metadata.test.ts src/shared/lib/seo/__tests__/certificate-share.test.ts --reporter=verbose
   ```
2. Configure `NEXT_PUBLIC_APP_URL` as required and re-run:
   - Unset / remove env var → 5/5 pass (fallback to `https://nexorium.in`)
   - `http://localhost:3000` (CI) → 4 failed | 1 passed
   - `https://nexorium.in` → 5/5 pass
   - `https://staging.nexorium.in` → 4 failed | 1 passed
   - `https://nexorium.in///` → 5/5 pass (normalized)
   - Whitespace `"   "` → 5/5 pass (fallback)
3. Observe failures: canonical URL, verification URL, LinkedIn `certUrl`, and embed badge use the configured base (`http://localhost:3000` / staging) while tests assert `https://nexorium.in`.

**Before-fix results (5 tests, 2 files):**

| Configuration | Passed | Failed | Notes |
| --- | ---: | ---: | --- |
| Unset | 5 | 0 | Fallback used |
| `http://localhost:3000` (CI) | 1 | 4 | All 4 URL tests failed |
| `https://nexorium.in` | 5 | 0 | Ambient env matched hardcoded expectation |
| `https://staging.nexorium.in` | 1 | 4 | Same 4 URL tests failed |
| `https://nexorium.in///` | 5 | 0 | Trailing slashes stripped by implementation |
| Whitespace `"   "` | 5 | 0 | Trimmed to empty → fallback |
| Empty `""` | — | — | Windows env block does not export a true empty value; code path is identical to whitespace (`trim()` → fallback) and is now explicitly covered via `vi.stubEnv(..., "")` |

**Root-cause file/line references (pre-fix assertions):**
- `src/shared/lib/seo/__tests__/metadata.test.ts:13-19`
- `src/shared/lib/seo/__tests__/certificate-share.test.ts:17-19`, `34-36`, `43`
- Implementation: `src/shared/lib/seo/seo.config.ts:25-37`, `src/modules/certificates/lib/share.ts:10-57`

## 6. Affected Files

**Modified (tests only):**
- `src/shared/lib/seo/__tests__/metadata.test.ts`
- `src/shared/lib/seo/__tests__/certificate-share.test.ts`

**Created:**
- `docs/qa/BUG-001-SEO-URL-MISMATCH.md`

**Inspected, not modified (application/config):**
- `src/shared/lib/seo/seo.config.ts`
- `src/shared/lib/seo/metadata.ts`
- `src/shared/lib/seo/json-ld.ts`
- `src/modules/certificates/lib/share.ts`
- `src/shared/lib/env.ts`
- `.github/workflows/ci.yml`
- `vitest.config.ts`
- `package.json`

## 7. Implementation Details

- Added top-level `afterEach(() => { vi.unstubAllEnvs(); })` in both test files so every test restores the original environment (including presence/absence of `NEXT_PUBLIC_APP_URL`).
- Existing four failing tests now explicitly stub `NEXT_PUBLIC_APP_URL`:
  - Production metadata test and LinkedIn/share tests stub `https://nexorium.in`.
  - Certificate public verification URL test stubs `undefined` to exercise the production fallback deterministically.
- Added a parameterized metadata matrix (`APP_URL_CASES`, 9 cases) covering unset fallback, empty string, whitespace-only, CI localhost, explicit production, custom staging (`https://staging.nexorium.in`), custom production (`https://app.nexorium.in`), trailing slashes (`https://nexorium.in///`), and surrounding whitespace + trailing slash. Each case asserts `getCanonicalBaseUrl()`, `buildCanonicalUrl()` root/leading/nested paths, canonical, robots, Open Graph, and Twitter metadata.
- Added a parameterized certificate sharing matrix (`SHARE_URL_ENV_CASES`, 7 cases) covering fallback, empty, whitespace, localhost, custom staging, custom production, and trailing slash normalization. Each case asserts verification URL, LinkedIn Add-to-Profile `certUrl`, LinkedIn sharing URL, X URL, WhatsApp URL, and embed badge HTML exactly.
- Strengthened existing assertions (no assertion weakened or removed): exact X/WhatsApp/LinkedIn share URLs and embed badge, LinkedIn share URL coverage, OG image/title/description/siteName/locale/type, Twitter card/creator/images, verification code URL encoding.
- Added an environment-isolation `describe` block: first test stubs a leak-check domain and verifies it takes effect; the following sequential test verifies `afterEach` + `vi.unstubAllEnvs()` restored the original host value and property presence.
- Used `toHaveProperty("type", "website")` / `toHaveProperty("card", "summary_large_image")` to satisfy strict TypeScript because Next's `Metadata` union type omits direct property access for those fields at compile time; runtime assertions are stricter/exact.

## 8. Before and After Test Results

**Before (targeted 2 files, 5 tests):**
- UNSET: 5 passed
- CI localhost: 4 failed, 1 passed
- Production: 5 passed
- Staging custom: 4 failed, 1 passed
- Trailing slash: 5 passed
- Whitespace: 5 passed

**After (targeted 2 files, 23 tests):** 23 passed under CI `http://localhost:3000`; full SEO directory (`metadata.test.ts`, `certificate-share.test.ts`, unchanged `json-ld.test.ts`) 27/27 passed under every host configuration tested.

| Suite / Command | Result |
| --- | --- |
| `npx vitest run src/shared/lib/seo/__tests__/metadata.test.ts src/shared/lib/seo/__tests__/certificate-share.test.ts` (CI env) | 2 files passed, 23/23 tests passed |
| `npx vitest run src/shared/lib/seo/__tests__` (SEO directory) | 3 files passed, 27/27 tests passed (includes 4 unchanged json-ld tests) |
| Full suite, no `NEXT_PUBLIC_APP_URL` | 58 passed files / 10 skipped; 315 passed / 74 skipped tests |
| Full suite, only `NEXT_PUBLIC_APP_URL=http://localhost:3000` | 58 passed files / 10 skipped; 315 passed / 74 skipped tests |
| Full suite, full CI placeholder env | 51 passed / 7 failed / 10 skipped files; 304 passed / 11 failed / 74 skipped tests (unrelated timeouts — see §12) |

## 9. Regression Test Coverage

| Requirement | Coverage |
| --- | --- |
| Default production URL fallback | Metadata matrix + certificate matrix (`env: undefined`); existing certificate verification test stubs `undefined` |
| Localhost URL configuration | Both matrices (`http://localhost:3000`); CI-env targeted run |
| Custom staging domain | Both matrices (`https://staging.nexorium.in`) |
| Custom production domain | Both matrices (`https://app.nexorium.in`) |
| Trailing slash normalization | Both matrices (`https://nexorium.in///`); metadata also surrounding whitespace + slash |
| Empty environment variable | Both matrices (`env: ""` via `vi.stubEnv`) |
| Whitespace environment variable | Both matrices (`"   \t  "`) |
| Canonical URL generation | `getCanonicalBaseUrl`, `buildCanonicalUrl` (`/`, with/without leading slash, nested path) in metadata matrix |
| Certificate public verification URL | Existing fallback test (incl. `encodeURIComponent`) + certificate matrix |
| LinkedIn Add-to-Profile URL | Existing parameter assertions + certificate matrix `certUrl` |
| LinkedIn sharing URL | Exact assertion in existing share test + certificate matrix |
| WhatsApp sharing URL | Exact assertion (incl. encoded text/URL) + certificate matrix |
| X sharing URL | Exact assertion (incl. encoded text/URL) + certificate matrix |
| Embed badge HTML | Exact HTML assertion + certificate matrix |
| Open Graph metadata | Expanded existing test + full `openGraph` assertions in metadata matrix |
| Twitter metadata | Expanded existing test + exact `twitter` object assertion in metadata matrix |
| Environment isolation between tests | Leak-check stub test followed by restoration test; top-level `afterEach(vi.unstubAllEnvs)` in both files |

## 10. Environment Testing Matrix

Host environment matrix after fix (`npx vitest run src/shared/lib/seo/__tests__` — 3 files, 27 tests):

| Configuration | Input | Result |
| --- | --- | --- |
| Unset | env removed | 27/27 passed |
| CI localhost | `http://localhost:3000` | 27/27 passed |
| Explicit production | `https://nexorium.in` | 27/27 passed |
| Custom staging | `https://staging.nexorium.in` | 27/27 passed |
| Trailing slashes | `https://nexorium.in///` | 27/27 passed |
| Whitespace | `"   "` | 27/27 passed |
| Empty string | `""` | Covered inside both parameterized suites via `vi.stubEnv("", "")` — passed (Windows env block cannot export a true empty variable; interpreted as unset at OS level) |

Additional in-suite parameterized cases: surrounding whitespace + trailing slash (`"  https://staging.nexorium.in/  "` → `https://staging.nexorium.in`), explicit production, custom production (`https://app.nexorium.in`).

## 11. Application Behavior Impact

- **No application source changes.** `getCanonicalBaseUrl`, `buildCanonicalUrl`, metadata generation, JSON-LD, and certificate sharing are untouched.
- Production fallback `https://nexorium.in` is preserved; valid `NEXT_PUBLIC_APP_URL` values (localhost, staging, custom production) are honored exactly as before.
- Trailing slash normalization, whitespace trimming, URL encoding, LinkedIn Add-to-Profile parameters, LinkedIn/X/WhatsApp sharing URLs, embed badge HTML, canonical metadata, Open Graph, Twitter metadata, and certificate verification URLs are preserved and now regression-tested.
- Test runtime is isolated per test: `vi.stubEnv` changes are reverted by `vi.unstubAllEnvs` after every test, including when a test fails.

## 12. Remaining Risks

- **Unrelated existing full-suite timeouts under placeholder Supabase env:** Running the full suite with all CI placeholder variables (`NEXT_PUBLIC_SUPABASE_URL=https://placeholder.supabase.co`, `NEXT_PUBLIC_SUPABASE_ANON_KEY=placeholder-anon-key`, `SUPABASE_SERVICE_ROLE_KEY=placeholder-service-role-key`) produces 11 `TestTimeoutError` failures across 7 unrelated files (payments, assessments, enrollments, projects, certificate entropy, RBAC). Reproduced with **only** the Supabase placeholders and with `NEXT_PUBLIC_APP_URL` unset: `getServerEnv()` passes validation, causing notification producers to call the real Supabase admin client against the placeholder host, which exceeds the 5s test timeout. This is unrelated to BUG-001, pre-existing, and not fixed per scope restrictions. Full suite with only `NEXT_PUBLIC_APP_URL=http://localhost:3000` passes 315/315 non-skipped tests.
- If the production fallback URL changes in `seo.config.ts`, tests must be updated intentionally (expected behavior); tests now fail only for genuine app changes rather than ambient env.
- Windows cannot export an empty env value; empty-string handling is verified via in-test stubbing, and works identically in Linux CI.
- No deployment/commit/push/PR performed; working tree also contains pre-existing unrelated QA changes that were left untouched.

## 13. Final Verification Status

| Check | Result |
| --- | --- |
| Four previously failing URL tests | PASS (all 23 targeted tests pass under CI env) |
| Targeted SEO directory with CI/localhost/unset/staging/trailing/whitespace | PASS (27/27 each) |
| New regression tests | PASS |
| Environment isolation verified | PASS |
| `npm test` without `NEXT_PUBLIC_APP_URL` | PASS (315 passed, 74 skipped) |
| `npm test` with `NEXT_PUBLIC_APP_URL=http://localhost:3000` | PASS (315 passed, 74 skipped) |
| `npm run typecheck` (pre-build and post-build) | PASS |
| `npm run lint` | PASS (0 errors/warnings) |
| `npm run build` | PASS (compiled successfully; 62/62 static pages) |
| `git diff --check` | PASS (no whitespace/conflict errors; only pre-existing CRLF informational warnings) |
| Unrelated full-CI-placeholder suite failures | Documented separately in §12; not modified per scope |
| **Verdict** | **FIXED AND VERIFIED** |
