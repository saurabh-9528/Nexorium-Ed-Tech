# Phase 08B — Security Review

**Date:** `2026-12-29`
**Branch:** `staging/nexorium-v1` (baseline commit `0136d58`, all Phase 08B work uncommitted)
**Scope:** Local repository, application code, SQL migrations, build/dependency and repository hygiene review for staging/GitHub release and future production deployment.
**Constraints honored:** No Supabase Cloud access, no production database changes, no real AISHE import/publication, no historical migration edits, no credential disclosure, no git add/commit/push, no Vercel deployment. Disposable local PostgreSQL 17 databases and synthetic/local test fixtures only.

**Security verdict:** **READY WITH CONDITIONS** — confirmed local security issues are fixed and verified; deployment conditions in Section 6 (cloud migration 29, production secrets/configuration, external-provider verification, CSP enforcement, AISHE permission) must be completed before production exposure.

---

## 1. Method & Evidence

- Reviewed migrations 1–29 (including new forward-only migration `20261229000003_phase07c_search_security_hardening.sql`), RLS policies, column ACLs, and RPC grants.
- Reviewed authentication guards, auth callback redirect handling, account lifecycle/recovery/anonymization services and repositories, storage URL routes, file validation, payment/webhook verification, Mux signing, notification worker auth, proxy trust handling, rate limiting, security headers, and environment/secret handling.
- Ran local synthetic verification (no cloud/production data):
  - Full verification suite (details in [PHASE-08B-FINAL-CODE-REVIEW.md](PHASE-08B-FINAL-CODE-REVIEW.md)): `typecheck`, `lint`, `fixtures:hls:verify`, `npm test`, `build`, full Playwright E2E, and DB suites on a fresh disposable PostgreSQL 17 database with all 29 migrations.
  - DB-backed security assertions in `src/modules/colleges/__tests__/college-approval.db.test.ts` (RPC attributes/grants, active-only ranking, approval RPC grants).
  - Phase 07 synthetic search matrix: 50/50 cases passed.
  - `npm audit --json`: **0 vulnerabilities** (info/low/moderate/high/critical all 0).
  - Repository secret scan across tracked + untracked non-ignored files (902 files at scan time): no high-confidence secret patterns and no JWT-like tokens. Only `.env.example` is tracked among env files; `.env.local`, `debug.log`, `.next`, `node_modules`, Playwright reports, and `tsconfig.tsbuildinfo` are ignored.

---

## 2. Confirmed Issues Fixed in Phase 08B

| ID | Severity | Area | Issue | Fix & Verification |
|---|---|---|---|---|
| SEC-08B-01 | **High** | Public college directory privacy | Public `searchColleges` projection used a broad mapping that could expose internal columns, including the private partner email-domain allowlist (`allowed_email_domains`), in public directory API responses. | Split explicit `PUBLIC_COLLEGE_COLUMNS` vs `INTERNAL_COLLEGE_COLUMNS` in `src/modules/colleges/repositories/colleges.repository.ts`; public search/fallback selects only public columns; internal lookups retain allowlist only where required. Unit tests added in `colleges.repository.test.ts`. |
| SEC-08B-02 | **High** | Search RPC privilege & `SECURITY DEFINER` | `public.search_colleges_ranked()` (migrations 27/28) was `SECURITY DEFINER` with `search_path=public`; migration 28 revoked `PUBLIC` but Supabase default function grants could leave `anon`/`authenticated` able to execute the privileged RPC through PostgREST. | New forward-only migration 29 recreates the RPC with the exact signature/semantics as `SECURITY INVOKER`, `SET search_path = ''`, fully schema-qualified objects and dynamically quoted `pg_trgm` schema, and `REVOKE ALL ... FROM PUBLIC, anon, authenticated; GRANT EXECUTE ... TO service_role`. DB test asserts `prosecdef=false`, pinned `search_path`, `anon=false`, `authenticated=false`, `service_role=true`, active-only ranking, and preserved offset behavior. |
| SEC-08B-03 | **Medium** | Account recovery state machine | Recovery consumed the one-time recovery token before clearing the Supabase Auth ban; a transient Auth failure permanently burned the token while leaving the account unavailable. | Reordered to clear Auth ban first, then atomically consume token and restore request status (`account-lifecycle.service.ts`). Unit test verifies first unban failure leaves token retryable and the retry calls real unban then consumes token. |
| SEC-08B-04 | **Medium** | Last active super-admin invariant | Active super-admin counts included deactivated/anonymized accounts, allowing self-deactivation or admin deletion to leave zero active super-admins. | Repository count now filters `is_active = true`, `deactivated_at IS NULL`, `anonymized_at IS NULL`; applied to self-deactivation and admin approval paths; covered by unit/service tests. |
| SEC-08B-05 | **Medium** | Orphaned deletion requests | If profile deactivation failed after creating a deletion request, an orphaned pending deletion request/token could remain. | Request cancellation rollback added on deactivation failure before Auth ban; covered by tests. |
| SEC-08B-06 | **Medium** | Anonymization failure state | Partial anonymization failures could leave the request in a processing state without a sanitized failure record; some update errors were silently ignored. | Repository update errors now throw; service catches failures, records sanitized `markProcessingFailed` best-effort, preserves non-released original email, and returns a safe retryable `502` message. Tests updated in `account-anonymization.service.test.ts`. |
| SEC-08B-07 | **Medium** | Recovery lookup & enumeration | Recovery profile lookup used a non-exact/wildcard-prone lookup and generic error handling needed to stay enumeration-safe. | Exact normalized email lookup (`.eq("email", email.trim().toLowerCase())`), generic recovery message, hashed tokens, rate limiting, and generic invalid/used responses verified in service/repository tests. |
| SEC-08B-08 | **Low/Medium** | Local Mailpit in production | `LOCAL_MAILPIT_HTTP_URL` could be honored in production if misconfigured, routing account recovery links to a local sink instead of Resend. | Exported `resolveLocalMailpitHttpUrl()` returns `null` whenever `NODE_ENV === "production"` and allows only loopback `http://127.0.0.1`/`localhost` URLs otherwise; tests added. Production env checklist requires leaving it unset. |
| SEC-08B-09 | **Low** | Search fallback filter injection/robustness | Fallback PostgREST `.or()` interpolation needed guaranteed removal of filter syntax characters; RPC offset past end lost pagination total. | Fallback reuses `normalizeSearchQuery` whitelist/sanitization; repository re-queries first row only when offset exceeds result set to preserve `total`. Unit tests cover injection-like input and past-end totals. |
| SEC-08B-10 | **Low** | Repository hygiene / documentation drift | `.gitignore` lacked protections for local Supabase metadata, credential env files, DB backups, AISHE datasets, local verification scripts, benchmark artifacts, and temp Playwright/auth artifacts; Phase 07 evidence had unsubstantiated/missing-script benchmark claims. | Expanded `.gitignore` (safe `.env.example` preserved, duplicate pattern removed); verified ignored paths; recreated synthetic Phase 07 evidence harness and corrected Phase 07 docs/runbooks with actual measured results and caveats. |

---

## 3. Control-Area Assessment

### 3.1 Public Search & Database
- **Effective after migration 29 (local DB only until cloud push):** RPC is `SECURITY INVOKER`, `search_path=''`, schema-qualified, `EXECUTE` only for `service_role`. Server-side repository calls it via `getSupabaseAdminClient()` (`server-only`), never from browser code.
- Only active institutions (`is_active = true`) are returned. Public column projection excludes internal provenance/curation columns and `allowed_email_domains`.
- Input validation: Zod `.strict()` with bounded string lengths (`q` ≤ 200, `limit` ≤ 50, enum filters); RPC clamps limit to 1–50 and offset ≥ 0. **Residual:** `page` has no upper bound; extremely large page values can produce large offsets or DB integer errors (500). Recommend adding a practical page cap. Public `/api/v1/colleges` has no dedicated route-level rate limit; Upstash rate limiting exists for auth/account/certificates/community/student actions. Recommend adding a public-search rate limit in proxy/route before high-traffic exposure.
- Migration 29 preserves signature, ranking/filter behavior, pagination clamping, and semantics; DB test confirms parity behavior.

### 3.2 Authentication & Account Lifecycle
- `requireAuth`/`requireRole` verify Supabase user, load profile, reject suspended/inactive (`403`), deactivated (`403`), and revoked sessions (`401`) using per-session `auth.sessions.created_at` binding; role/partner-college checks enforced server-side.
- Auth callback pins redirects to configured `NEXT_PUBLIC_APP_URL` origin and restricts `next` to safe same-origin paths plus explicit `/reset-password` allowlist.
- Account deletion/recovery/anonymization: 30-day recovery deadline, 30-minute hashed one-time tokens (SHA-256), rate limits, enumeration-safe recovery messaging, active-super-admin invariants, Auth ban ordering, rollback on failure, anonymization cleanup/retry states, and admin approval/rejection restrictions (cannot self-approve; only `super_admin` can approve another `super_admin`).
- RLS migration 26 blocks direct PostgREST updates from suspended/deactivated/anonymized JWTs for `profiles` and `student_profiles`. Column ACLs migration 19 restrict direct `colleges` table access.
- **Not live-verified here:** Supabase Auth Admin ban/unban/anonymize, actual session cookie flows, and RLS behavior in hosted Supabase were not exercised (no Cloud access). Validate on staging before production (Section 6).

### 3.3 Storage & File Uploads
- Three private buckets defined in migrations (`student-verification-docs`, `student-resumes`, `assignment-submissions`, `public=false`).
- Verification document upload: role-gated (`student`), 5 MB cap, declared MIME allowlist (PDF/JPEG/PNG/WebP) **and** magic-byte signature verification, UUID-based storage paths; empty/mismatched/script/SVG/HTML files rejected.
- Assignment submissions: 10 MB cap, MIME allowlist with magic-byte validation; private storage. **Residual:** no antivirus/content-disarm scan for zip/text/office-like attachments; follow least-privilege access and consider scanning if submissions become public-facing or shared broadly.
- Signed URL endpoints (admin/student verification document, partner/admin resume, assignment/submission files) enforce roles/ownership and set `Cache-Control: private, no-store, no-cache, must-revalidate`, `Pragma: no-cache`, `Expires: 0`; signed URLs use short TTL (300s in reviewed routes). **Residual (known):** stateless signed URLs remain valid until expiry after account suspension/revocation (up to TTL).

### 3.4 Payments & Webhooks
- Razorpay webhook verifies HMAC-SHA256 over the raw body using `RAZORPAY_WEBHOOK_SECRET` with length-checked `crypto.timingSafeEqual`; invalid signature returns `401`.
- Checkout verification uses HMAC-SHA256 over `gatewayOrderId|gatewayPaymentId` with `RAZORPAY_KEY_SECRET`; signature verification alone never activates enrollment (webhook-driven atomic settlement RPC remains the activation path). Payment DB coordination/settlement tests pass on fresh PostgreSQL 17 (including serialized order-coordination suite).
- Missing keys fail closed with clear errors; test keys must not be used in production (see env checklist).

### 3.5 Video Playback (Mux)
- Mux adapter signs protected playback JWT (RS256, `kid`, `sub=playbackId`, `aud="v"`, bounded `exp`) using server-only signing key; TTL bounded 60–14,400s (default 3600s).
- Missing/invalid signing keys or non-RSA key material fail closed (`503 SIGNING_CONFIG_MISSING` / `SIGNING_CONFIG_INVALID`); only explicitly public preview lessons use unsigned URLs. Playback route enforces course/lesson access rules and sets `no-store` headers. No secrets logged.
- Mux management token/webhook env vars are reserved/unused in current code; no Mux webhook route exists.

### 3.6 Notification Worker
- `GET/POST /api/internal/notifications/process` requires `CRON_SECRET` matching `^\S{16,256}$`; missing/invalid secret returns `503`; compares `Authorization: Bearer <secret>` with `timingSafeEqual`; unauthorized returns `401`; errors return `503`; responses set `Cache-Control: private, no-store`. Outbox worker DB suite passes 20/20 on isolated fresh DB.

### 3.7 Web Headers, Proxy Trust & Rate Limiting
- Headers: `X-Content-Type-Options: nosniff`, `X-Frame-Options: DENY`, `Referrer-Policy: strict-origin-when-cross-origin`, `Permissions-Policy` (camera/mic/geolocation disabled, payment limited to self/Razorpay), `poweredByHeader: false`, HSTS only when production + HTTPS `NEXT_PUBLIC_APP_URL`.
- **Condition:** CSP is deployed in `Content-Security-Policy-Report-Only` mode and includes `'unsafe-inline'` for script/style (needed for Next/Razorpay integration). Report-Only does not enforce; validate reports on staging and switch to enforced policy as a follow-up (also assess nonce/hash strategy to reduce `'unsafe-inline'`).
- Client IP metadata: `extractTrustedRequestMeta` ignores spoofable leftmost XFF, uses rightmost chain or provider-specific headers, bounds header/UA lengths, and in production with default `none` does not trust headers (returns `null`). Set `TRUSTED_PROXY_PROVIDER=vercel` on Vercel.
- Rate limiting: Upstash Redis sliding-window when `UPSTASH_REDIS_REST_URL` + `UPSTASH_REDIS_REST_TOKEN` are set; falls back to bounded in-memory limiter when missing (not effective across serverless instances). **Condition:** configure Upstash in production.

### 3.8 Secrets, Repository Hygiene & Dependencies
- Secret scan of 902 non-ignored tracked/untracked files: no high-confidence secret patterns, no JWT-like strings. Only `.env.example` tracked env file with safe placeholders.
- `.gitignore` now covers local Supabase metadata (`.temp`, `.branches`, `.supabase`), all `.env*` except examples, DB backups/dumps, AISHE raw/processed datasets (`xlsx/xls`, `aishe-data`, `scripts/aishe/data`, `institutions_*.csv`), local verification scripts (`.local/`, `scripts/local/`, `scripts/*.local.*`), temporary benchmark artifacts (`benchmark-*.mjs`), `node_modules`, `.next`, Playwright reports/test-results, local auth state, debug logs, and `tsconfig.tsbuildinfo`. `.env.local` and `debug.log` were confirmed ignored and not read/disclosed.
- `npm audit`: **0 vulnerabilities**. Lockfile is committed. `npm ls --depth=0` reports two **extraneous** local packages (`@img/sharp-wasm32`, `@emnapi/runtime`) left in `node_modules` from a prior offline install; they are not in `package.json` and are untracked. Run a fresh online `npm ci` in a clean environment (and CI/Vercel already uses `npm ci`) to avoid extraneous local modules.
- Historical QA remediation evidence logs/CSV files in the working tree were included in the secret scan; no secrets detected. They are synthetic/placeholder evidence and preserved intentionally. Re-run the pre-commit secret scan before making the repository public.
- CI workflow (`.github/workflows/ci.yml`) runs typecheck/lint/unit/build and PostgreSQL 17 integration/E2E with `npm ci`. **Notes:** push triggers are `main` and `feat/nexorium-platform-v1` (not `staging/nexorium-v1` — open a PR or adjust triggers to get CI on staging); CI's regular DB suite list does not include the account-lifecycle/anonymization and p05c04b account-integrity DB files. These are coverage/automation conditions, not runtime vulnerabilities.

---

## 4. Non-Functional Security Notes

- **AISHE data licensing:** Real AISHE data publication remains **blocked** pending written DoHE permission (`docs/compliance/AISHE-DATA-USAGE.md`). No real AISHE data or raw spreadsheets are committed. The platform can launch with an empty directory and Path C unlisted-college requests.
- **Search performance/availability:** Synthetic 100k benchmark (local PG16, Phase 08B) shows exact-code 26.98/37.38 ms (median/P95), text+state 258.01/356.32 ms, category+state 51.71/70.77 ms, state+district 54.51/64.88 ms. Text+state exceeds earlier latency targets; consider further optimization/rate limit if public traffic grows. Detailed table and caveats are in [PHASE-07-ADVANCED-COLLEGE-SEARCH.md](PHASE-07-ADVANCED-COLLEGE-SEARCH.md).
- **Error handling:** Global `formatSafeError` maps `ApiError`/`ZodError` safely and returns generic `500 INTERNAL_ERROR` without leaking raw SQL/stack details; server-side 5xx logs include request ID.
- **Evidence preservation:** Historical modified QA screenshots (54 tracked PNGs plus untracked screenshots) and new Phase 07 screenshots (`docs/qa/screenshots/phase-07-advanced-search/`) were preserved; no unrelated files deleted.

---

## 5. Verification Snapshot

| Check | Result |
|---|---|
| `npm audit --json` | **0 vulnerabilities** |
| Secret-pattern / JWT-like scan (902 eligible files) | **No hits** |
| `.env*` tracked files | Only safe `.env.example` |
| Disposable PostgreSQL 17 with all 29 migrations — `college-approval.db.test.ts` | **Pass**, includes search RPC hardening assertions |
| Full local regression (typecheck, lint, fixtures verify, unit, build, E2E) | **Pass** — see [PHASE-08B-FINAL-CODE-REVIEW.md](PHASE-08B-FINAL-CODE-REVIEW.md) |
| Live Supabase Auth/RLS/Storage/payment/video/email on staging | **Not performed in Phase 08B (no cloud access)** |

---

## 6. Deployment Conditions (Must Complete Before Production)

1. **Apply migration 29 to cloud (after backup and approval)**; verify `search_colleges_ranked` is `SECURITY INVOKER`, `search_path=''`, and executable only by `service_role`. Cloud migrations 1–28 were already applied and verified by the project owner.
2. **Complete [PRODUCTION-ENV-CHECKLIST.md](../operations/PRODUCTION-ENV-CHECKLIST.md):** set Supabase URL/anon/service-role keys, Upstash URL/token, `TRUSTED_PROXY_PROVIDER=vercel`, live/consistent Razorpay keys and webhook secret, Resend key + verified sender (and leave `LOCAL_MAILPIT_HTTP_URL` unset), Mux signing key ID/private key if protected video is enabled, and strong `CRON_SECRET`; configure auth `site_url`/redirect allowlist and require email confirmation; verify all 3 private storage buckets and policies.
3. **Validate external integrations on staging:** Supabase Auth admin ban/unban/anonymize + session revocation/RLS, Storage signed URLs, Razorpay test checkout/webhook, Mux signed HLS playback, Resend email delivery, notification worker schedule.
4. **Enforce CSP:** validate `Content-Security-Policy-Report-Only` reports on staging, then promote to enforced `Content-Security-Policy` (review `'unsafe-inline'`).
5. **AISHE publication gate:** do not import or publish real AISHE data until written DoHE permission is archived.
6. **Abuse hardening:** add rate limiting for public `/api/v1/colleges` and cap `page`; configure Upstash so auth/account rate limits are shared.
7. **Supply chain / CI:** use fresh `npm ci` (avoids local extraneous packages), open a PR or update triggers for `staging/nexorium-v1`, and add account-lifecycle DB suites to CI if desired.
8. **Re-run secret scan immediately before pushing/staging commits** and never stage `.env.local`, `debug.log`, local Supabase metadata, AISHE datasets, or Playwright temp reports.

---

## 7. Verdict

**READY WITH CONDITIONS.** No confirmed high-severity local code/security blocker remains after Phase 08B fixes. Conditions above are deployment, external-verification, and hardening gates rather than unresolved local code defects. AISHE real-data publication remains **BLOCKED** pending written permission.
