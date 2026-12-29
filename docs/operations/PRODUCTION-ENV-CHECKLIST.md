# Production Environment Variable Checklist

*(Never print, commit, or paste secret values into tickets, logs, screenshots, or chat. This checklist documents variable names and behavior only.)*

- **Last reviewed:** `2026-12-29` (Phase 08B); updated `2026-12-29` (Phase 08C) for owner-verified cloud migrations 1–29
- **Applies to:** Vercel Production deployment of `staging/nexorium-v1`
- **Validation source:** `src/shared/lib/env.ts`, `src/proxy.ts`, and runtime adapters/services
- **Local template:** [`.env.example`](../../.env.example) (safe placeholders only; never put real values in it)

## Quick rules for Vercel

1. Set variables per Vercel environment (`Production`, `Preview`, `Development`) in **Project Settings → Environment Variables** or with `vercel env add <NAME> production`.
2. Only variables prefixed `NEXT_PUBLIC_` are exposed to the browser. **Never** prefix `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RESEND_API_KEY`, `UPSTASH_REDIS_REST_TOKEN`, `CRON_SECRET`, `MUX_SIGNING_PRIVATE_KEY`, `MUX_TOKEN_SECRET`, or `MUX_WEBHOOK_SECRET` with `NEXT_PUBLIC_`.
3. `NEXT_PUBLIC_*` values are inlined into the client bundle at **build time**. After changing any `NEXT_PUBLIC_*` variable, trigger a fresh deployment (redeploy); runtime-only server variables still require a new deployment to be picked up by existing functions.
4. Never upload `.env.local` or any `.env*` file. Vercel variables are the only production source of configuration.
5. Confirm cloud migrations 1–29 are applied and verified on the target project (latest: `20261229000003_phase07c_search_security_hardening.sql`) before relying on the hardened search RPC in production; never re-apply an already-applied migration.

## Full Variable Table

| Variable | Required / Optional | Exposure | Purpose | Production requirement | Missing / invalid value behavior | Vercel instructions |
|---|---|---|---|---|---|---|
| `NODE_ENV` | Platform-provided | Server | Runtime environment mode (`development` / `test` / `production`). | Must be `production` on Vercel Production (Vercel sets this automatically). Do **not** override it in Vercel env vars. | Zod default is `development` when absent. In production, `LOCAL_MAILPIT_HTTP_URL` is ignored based on this value, and proxy IP handling treats `none` as untrusted. | Leave unset in the Vercel dashboard; Vercel supplies `production` for Production deployments. |
| `NEXT_PUBLIC_APP_URL` | **Required** | Client + Server (public) | Canonical origin for SEO metadata, auth callback redirect pinning, recovery email links, and notification action URLs. | Exact HTTPS origin of the production site with **no trailing slash** (e.g. `https://app.example.com`). Must match Supabase Auth `site_url`. | Defaults to `http://localhost:3000`; production links/redirects would target localhost and callback origin pinning could fail. Invalid URL fails env parsing. | Add to Production (and Preview with the preview origin) as a plain variable; redeploy after changes. |
| `NEXT_PUBLIC_SUPABASE_URL` | **Required** | Client + Server (public) | Supabase project REST/Auth/Storage endpoint used by browser and server clients. | Production Supabase project URL (`https://<project-ref>.supabase.co`). | Missing/invalid URL fails public/server env parsing (`env.ts`) and Supabase clients cannot initialize. Placeholder values make `isSupabaseConfigured()` return `false` (public directory shows load error). | Add to Production; value is baked into the client bundle, so redeploy. |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | **Required** | Client + Server (public) | Supabase anon/publishable key for browser and SSR clients; access is constrained by RLS. | Production project anon key. | Missing/empty fails env parsing (`min(1)`) and all Supabase auth/data access fails. Placeholder values make `isSupabaseConfigured()` return `false`. | Add to Production; value is baked into the client bundle, so redeploy. |
| `SUPABASE_SERVICE_ROLE_KEY` | **Required** | **Server only** (secret) | Privileged server client used for admin operations, RPC calls, storage signing, account lifecycle/anonymization, and server-side reads. Bypasses RLS. | Production project service-role key. Strictly server-only (`import "server-only"` guard in `src/shared/lib/supabase/admin.ts`). | Missing/empty throws `Invalid server environment variables` for server env consumers; `isSupabaseConfigured()` returns `false`, so public directory/search data paths fail closed. | Add to Production as a sensitive/server-only variable. Never prefix `NEXT_PUBLIC_` and never copy into client code. Rotate immediately if exposed. |
| `UPSTASH_REDIS_REST_URL` | **Required for multi-instance rate limiting** (optional for local dev) | Server only | Upstash Redis REST endpoint backing distributed rate limiting (`@upstash/ratelimit`). | Production Upstash Redis database URL. Required for effective rate limiting across Vercel serverless instances (auth, account recovery, deletion, search limits). | If URL or token is missing, `getRateLimiter()` silently falls back to an **in-memory, per-instance** limiter, which is not effective across serverless instances/restarts. Malformed URL can fail validation/Upstash construction on rate-limited routes. | Add URL + token to Production; both must be set together. |
| `UPSTASH_REDIS_REST_TOKEN` | **Required for multi-instance rate limiting** (optional for local dev) | Server only (secret) | Auth token for Upstash Redis REST. | Production Upstash REST token. | Missing token (even with URL set) falls back to in-memory limiter. | Add to Production; keep server-only and rotate if exposed. |
| `NEXT_PUBLIC_RAZORPAY_KEY_ID` | Optional (required if online payments enabled) | Client + Server (public) | Razorpay public Key ID passed to Standard Checkout in the browser. | Live Razorpay Key ID (`rzp_live_...`) and it **must match** server-side `RAZORPAY_KEY_ID`. | Missing: checkout UI shows a clear configuration message instead of breaking; payment initialization cannot succeed. Mismatch with server key causes gateway auth/checkout failure. | Add to Production; baked into client bundle, so redeploy. Keep test keys only in Preview/Development. |
| `RAZORPAY_KEY_ID` | Optional (required if online payments enabled) | **Server only** | Razorpay Key ID used to authenticate Orders API and capture/verify calls. | Live Razorpay Key ID, identical to `NEXT_PUBLIC_RAZORPAY_KEY_ID`. | Missing (with secret): payment gateway adapter throws `503 INTERNAL_ERROR` / configuration error; order creation fails gracefully. | Add to Production; do not prefix `NEXT_PUBLIC_`. |
| `RAZORPAY_KEY_SECRET` | Optional (required if online payments enabled) | **Server only** (secret) | Razorpay Key Secret for Basic Auth to the Orders API and checkout signature verification. | Live Razorpay Key Secret. | Missing: payment gateway calls return `503 INTERNAL_ERROR`; checkout signature verification returns `false` and is rejected. | Add to Production as sensitive; rotate if exposed. |
| `RAZORPAY_WEBHOOK_SECRET` | Optional (required if Razorpay webhooks enabled) | **Server only** (secret) | Verifies `X-Razorpay-Signature` on `POST /api/v1/webhooks/razorpay`. | Webhook secret configured on the Razorpay webhook endpoint pointing to `${NEXT_PUBLIC_APP_URL}/api/v1/webhooks/razorpay`. | Missing or wrong secret: webhook signature verification fails closed (`false`), webhook is rejected, payments cannot be reconciled automatically. | Add secret to Production; configure matching webhook URL/events in Razorpay dashboard. |
| `RESEND_API_KEY` | **Required for transactional email** (recommended) | **Server only** (secret) | Resend API key for transactional email (student verification/notifications, account recovery links). | Production Resend API key with a verified sending domain. | Missing: `ResendEmailProvider` returns `{ sent: false, provider: "noop-local" }` without throwing — emails are silently **not delivered** (including account recovery emails). | Add to Production as sensitive. Verify domain (SPF/DKIM/DMARC) in Resend before launch. |
| `EMAIL_FROM_ADDRESS` | **Required with Resend** | Server only | Sender address for Resend and local Mailpit payloads. | Verified sender address on the Resend domain (e.g. `no-reply@yourdomain.com`). Must be a valid email if set (`z.string().email()`). | Falls back to `noreply@nexorium.example.com`; Resend will reject or deliver from an unverified/placeholder sender. Invalid email fails env parsing. | Add to Production; align with Resend verified domain. |
| `RESEND_FROM_EMAIL` | Optional (legacy alias) | Server only | Legacy sender override; `resend.adapter.ts` checks it **before** `EMAIL_FROM_ADDRESS`. | Leave unset in production when using `EMAIL_FROM_ADDRESS` to avoid a stale sender silently taking precedence. | No runtime error; if set it overrides `EMAIL_FROM_ADDRESS`. | Do not set unless intentionally using the legacy alias; prefer `EMAIL_FROM_ADDRESS`. |
| `LOCAL_MAILPIT_HTTP_URL` | **Development/test only** — must be unset in Production | Server only (local only) | Local Mailpit HTTP endpoint (`http://127.0.0.1:<port>` or `http://localhost:<port>`) used for account recovery email testing. | **Do not set on Vercel Production or Preview.** Code hard-ignores this variable when `NODE_ENV=production` and rejects non-loopback URLs. | Unset is normal in production; recovery emails use Resend. If accidentally set in production it is ignored; in non-production, non-loopback URLs are also ignored. | Leave unset in Vercel. Use only in local `.env.local` with a loopback URL. |
| `MUX_SIGNING_KEY_ID` | Optional (required for protected/signed video playback) | **Server only** | Mux signing key ID for generating signed HLS playback tokens. | Production Mux signing key ID paired with `MUX_SIGNING_PRIVATE_KEY`. | Missing: protected signed playback fails with `503 SIGNING_CONFIG_MISSING`; public/unprotected video behavior is unaffected. | Add to Production if protected course videos are enabled. |
| `MUX_SIGNING_PRIVATE_KEY` | Optional (required for protected/signed video playback) | **Server only** (secret) | Mux signing private key (PEM; literal `\n` escapes or base64-encoded PEM accepted) used to sign short-lived playback tokens. | Production Mux private signing key. | Missing or malformed: protected playback fails with `503 SIGNING_CONFIG_MISSING` / `SIGNING_CONFIG_INVALID`; public playback unaffected. | Add to Production as sensitive; rotate via Mux if exposed. |
| `MUX_TOKEN_ID` | Optional (reserved, currently unused at runtime) | Server only | Reserved for future Mux management API usage; declared in env schema only and not read by current runtime code. | No production requirement for current feature set. | No runtime effect if missing. | Omit unless a future integration starts using it. |
| `MUX_TOKEN_SECRET` | Optional (reserved, currently unused at runtime) | **Server only** (secret) | Reserved for future Mux management API usage. | No production requirement for current feature set. | No runtime effect if missing. | Omit unless a future integration starts using it. |
| `MUX_WEBHOOK_SECRET` | Optional (reserved, currently unused at runtime) | **Server only** (secret) | Reserved for future Mux webhook verification; no Mux webhook route exists in current code. | No production requirement for current feature set. | No runtime effect if missing. | Omit unless a Mux webhook route is added. |
| `CRON_SECRET` | Recommended (required to enable notification worker) | **Server only** (secret) | Bearer secret protecting `GET`/`POST /api/internal/notifications/process` (durable notification outbox worker/email dispatch). | Random secret of 16–256 non-whitespace characters (e.g. 32-byte hex). Configure the scheduler to send `Authorization: Bearer <CRON_SECRET>`. | Missing, shorter than 16 chars, longer than 256, or containing whitespace: route returns `503` and the worker is disabled (outbox emails are not processed). Wrong/missing header returns `401`/`403` (worker rejects). | Add to Production. Configure a Vercel Cron Job (or external scheduler) targeting `/api/internal/notifications/process`; Vercel Cron can send the `CRON_SECRET` bearer header automatically when the env var is set. Verify the schedule cadence in the Vercel project. |
| `TRUSTED_PROXY_PROVIDER` | **Recommended on Vercel** | Server only | Selects how client IP metadata is extracted from proxy headers (`none` \| `vercel` \| `cloudflare` \| `reverse_proxy`). | Set to `vercel` on Vercel so `x-vercel-forwarded-for` / rightmost `x-forwarded-for` is trusted. | Defaults/unset behaves as `none`; in production `none` returns `ipAddress: null` (no spoofable XFF trusted). Rate limiting/audit metadata loses client IP. Invalid value is rejected during schema parsing / treated as `none` by resolver. | Add `TRUSTED_PROXY_PROVIDER=vercel` to Production (and Preview). |
| `TRUSTED_PROXY_HOPS` | Optional | Server only | Number of trusted hops from the right of `X-Forwarded-For` when `TRUSTED_PROXY_PROVIDER=reverse_proxy`. | Only needed for custom reverse proxy setups; ignored for `vercel`/`cloudflare`/`none`. Default `1`, clamped to `1..10`. | Missing defaults to `1`; non-numeric/less than 1 defaults to `1`. No effect unless provider is `reverse_proxy`. | Omit on Vercel unless using `reverse_proxy`. |
| `SENTRY_DSN` | Optional (reserved, not wired) | Server only | Reserved for error monitoring; declared in env schema only — no Sentry SDK initialization exists in current code. | No runtime requirement. | No runtime effect if missing/unset. | Omit unless a Sentry integration is added. |
| `NEXT_PUBLIC_POSTHOG_KEY` | Optional (reserved, not wired) | Client + Server (public) | Reserved for product analytics; declared in env schema only — no PostHog initialization exists in current code. | No runtime requirement. | No runtime effect if missing/unset. | Omit unless a PostHog integration is added. |
| `NEXT_PUBLIC_POSTHOG_HOST` | Optional (reserved, not wired) | Client + Server (public) | Reserved PostHog host URL; declared in env schema only. | No runtime requirement. If ever set, must be a valid URL. | No runtime effect if missing/unset; invalid URL would fail env parsing if env schema is evaluated with it set. | Omit unless a PostHog integration is added. |

### Test / local-only variables — never configure on Vercel

| Variable | Purpose | Where allowed |
|---|---|---|
| `NEXORIUM_TEST_DATABASE_URL` | Disposable loopback PostgreSQL test database URL for DB suites and AISHE scripts; guarded by loopback + `*test*` database name checks. | Local/CI disposable test DB only. Never Production/Preview. |
| `NEXORIUM_PSQL_PATH` | Absolute path to the `psql` binary used by DB-backed tests. | Local/CI only. |
| `NEXORIUM_ISOLATED_OUTBOX=1` | Opt-in flag for isolated notification worker DB suite on a dedicated empty database. | CI/test only. |
| `NEXORIUM_EVENT_INTEGRATION=1` | Opt-in flag for business-events integration DB suite. | CI/test only. |

## Service Configuration Checklists

### Supabase Auth
- [ ] `site_url` equals the exact HTTPS `NEXT_PUBLIC_APP_URL` (no trailing slash).
- [ ] `additional_redirect_urls` include the auth callback and recovery destinations: `/auth/callback`, `/auth/callback?next=/dashboard`, `/auth/callback?next=/reset-password`, `/recover-account` (adjust to the exact allowed paths used by the callback allowlist).
- [ ] **Email confirmation is enabled** (`mailer_autoconfirm = false`). Partner-college automatic email verification trusts the verified account email domain against `allowed_email_domains`; disabling email confirmation would allow unverified email ownership.
- [ ] Password reset / signup confirmation emails are deliverable: configure Supabase Auth SMTP (custom SMTP with verified sender) or confirm Supabase's default email service meets launch limits; verify sender domain.
- [ ] Auth rate limits / abuse protection reviewed in Supabase dashboard.
- [ ] Recovery/deletion redirect URLs are allowlisted and do not accept arbitrary external origins.
- [ ] Leaked-password protection (if available on plan) enabled; JWT expiry/refresh settings reviewed.

### Supabase Database & RPCs
- [ ] All pending forward-only migrations applied to production **after approval** and backup. Local repository has 29 migrations; cloud state was not accessed during Phase 08B/08C (migrations 1–29 applied and owner-verified), so verify parity with `supabase migration list` before rollout. Never edit historical migrations.
- [ ] Verify `public.search_colleges_ranked(text,text,text,text,text,text,text,text,boolean,integer,integer)` has `SECURITY INVOKER`, pinned empty `search_path`, and `EXECUTE` only for `service_role` (migration 29).
- [ ] `pg_trgm` extension available in the project (created by migration 27; migration 29 resolves extension schema dynamically).
- [ ] RLS enabled on all public tables; public directory reads use column-level ACLs (no private columns exposed).
- [ ] No production data imported from AISHE until written DoHE publication permission is archived (see `docs/compliance/`).

### Supabase Storage
- [ ] All 3 buckets exist and remain **private** (`public = false`):
  - `student-verification-docs`
  - `student-resumes`
  - `assignment-submissions`
- [ ] Storage RLS policies for all 12 policies applied (from migrations 3, 4, 6) and verified with non-service roles.
- [ ] No bucket is configured as a public bucket or has public object URLs enabled.
- [ ] Signed URL TTLs remain short-lived (verification document route uses 300 seconds) and responses set `Cache-Control: private, no-store`.

### Email & Notifications
- [ ] `RESEND_API_KEY` + `EMAIL_FROM_ADDRESS` set in Production; sending domain verified in Resend (SPF/DKIM).
- [ ] `RESEND_FROM_EMAIL` left unset (prefer `EMAIL_FROM_ADDRESS`).
- [ ] `LOCAL_MAILPIT_HTTP_URL` **not** set in Vercel (production code ignores it, but it must not be configured).
- [ ] `CRON_SECRET` configured (≥16 non-whitespace chars) and scheduler calls `/api/internal/notifications/process` with `Authorization: Bearer <CRON_SECRET>`.
- [ ] Notification worker route reachable only through Vercel/server infrastructure and returns `503` when secret is unset/invalid (fail-closed).
- [ ] Outbox retry/reconciliation behavior verified after first scheduled runs.
- [ ] Account recovery email links point to the production origin (`NEXT_PUBLIC_APP_URL`) and use the `/recover-account?token=...` route.

### Payments (Razorpay)
- [ ] `NEXT_PUBLIC_RAZORPAY_KEY_ID` and `RAZORPAY_KEY_ID` are the same **live** key ID; `RAZORPAY_KEY_SECRET` is the live secret.
- [ ] `RAZORPAY_WEBHOOK_SECRET` matches the webhook configured at `${NEXT_PUBLIC_APP_URL}/api/v1/webhooks/razorpay`.
- [ ] Webhook URL reachable over HTTPS; event subscriptions cover order/payment events consumed by the handler; test webhook signature in Razorpay dashboard.
- [ ] Test keys (`rzp_test_*`) are not used in Production.
- [ ] Checkout displays a clear configuration message if keys are omitted (payments can be disabled without breaking other pages).

### Video (Mux)
- [ ] `MUX_SIGNING_KEY_ID` and `MUX_SIGNING_PRIVATE_KEY` set if protected video playback is enabled.
- [ ] Private key stored as a sensitive variable; rotation procedure documented.
- [ ] Playback endpoint uses short-lived bounded TTLs (60s–14400s; default 3600s).

### Rate Limiting & Proxy
- [ ] `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` both set so rate limiting is shared across serverless instances.
- [ ] `TRUSTED_PROXY_PROVIDER=vercel` in Production so client IP metadata is extracted from Vercel's trusted headers.
- [ ] Verify login, registration, recovery, account deletion, and public search rate-limit responses under load.

### Deployment Verification (after setting variables)
- [ ] `npm run typecheck`, `npm run lint`, `npm run build` pass on the release commit.
- [ ] `GET /api/v1/health` returns healthy.
- [ ] Public `/colleges` loads directory/search against production Supabase.
- [ ] Auth signup/login/logout/reset flows work with production `site_url` + redirect allowlist.
- [ ] Protected student document signed-URL endpoint returns `Cache-Control: no-store` and expires.
- [ ] Notification worker rejects unauthenticated requests and processes a synthetic/test outbox item when cron runs.
- [ ] Razorpay webhook rejects invalid signature and accepts valid test/live signature per environment.
- [ ] No secret value appears in client bundles (`NEXT_PUBLIC_*` search) or logs.
