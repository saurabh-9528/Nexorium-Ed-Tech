# Deployment & Environments — Nexorium Ed Tech

## 1. Environment Topology

| Environment | Branch | Hosting | Database | Purpose |
| :--- | :--- | :--- | :--- | :--- |
| **Local Development** | `feat/*`, `fix/*` | `localhost:3000` | Local Supabase CLI (`supabase start`) or isolated dev project | Feature development, unit/integration testing |
| **Preview / Staging** | Pull Requests | Vercel Preview Deployments | Dedicated Supabase Staging Project | PR QA, migration dry-runs, E2E verification |
| **Production** | `main` (protected) | Vercel Production | Dedicated Supabase Production Project | Live pan-India student, college, and partner traffic |

---

## 2. CI/CD Pipeline (GitHub Actions + Vercel)

Every Pull Request targeting `main` must pass the following automated gates before merge:

1. **Dependency & Lockfile Integrity:** `npm ci` (ensures deterministic installs from `package-lock.json`).
2. **Static Analysis & Type Safety:**
   - `npm run lint` (ESLint strict rules, zero warnings/errors)
   - `npm run typecheck` (`tsc --noEmit` with `"strict": true` and `"noUncheckedIndexedAccess": true`)
3. **Automated Tests:** `npm test` (Vitest unit & integration suite covering schemas, RBAC guards, rate limiters, audit scrubbing, and domain services).
4. **Build Verification:** `npm run build` (Next.js production bundle check; fails if server-only secrets are imported in client components).
5. **Database Migrations:**
   - Staging migrations are applied via `supabase db push` in CI before Vercel Preview promotion.
   - Production migrations require manual approval in GitHub Environments and a verified pre-migration backup snapshot.

---

## 3. Environment Variables & Secrets Management

- **Source of Truth:** `.env.example` documents all required keys with safe placeholders.
- **Vercel Secret Scopes:**
  - `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `RESEND_API_KEY`, `MUX_TOKEN_SECRET`, and `UPSTASH_REDIS_REST_TOKEN` are configured **only** in Vercel Encrypted Environment Variables (Serverless/Edge runtime) and **never** prefixed with `NEXT_PUBLIC_`.
  - `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and `NEXT_PUBLIC_POSTHOG_KEY` are safe for client exposure and constrained by RLS/domain allowlists.
- **Key Rotation:** Rotate `RAZORPAY_WEBHOOK_SECRET`, `SUPABASE_SERVICE_ROLE_KEY`, and third-party API tokens every 90 days or immediately upon suspected exposure.

---

## 4. Production Readiness Checklist

- [ ] Supabase RLS enabled on 100% of `public` tables.
- [ ] Private storage buckets (`id-proofs`, `submissions`, `resumes`) configured with no public access.
- [ ] Upstash Redis rate limiting enabled on auth, verification, and certificate lookup routes.
- [ ] Sentry source maps uploaded during Vercel build; PII scrubbing enabled.
- [ ] Razorpay live webhook endpoint registered at `https://<domain>/api/v1/webhooks/razorpay` with HMAC secret verified.
- [ ] Custom domain TLS/HSTS enforced on Vercel.

## Notification worker readiness

Keep schedules disabled until separately authorized. Apply migration 13 after the outbox foundation. Configure server-only CRON_SECRET separately from provider and Supabase credentials. Follow the [delivery runbook](remediation/phase-2/P2-T07-F1-delivery-runbook.md) for staging POST, hosting limits, inactive schedule example, alerts and rollback. No live job is configured by this change.
