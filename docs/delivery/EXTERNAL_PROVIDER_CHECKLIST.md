# External Provider Readiness Checklist

**Updated:** 2026-12-27 (Batch 05)

## 1. Supabase (`EXT-DB-1`, `EXT-DB-2`, `BUG-015`)
- [ ] Configure `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.
- [ ] Confirm **Email Confirmation** is enabled in Supabase Auth (`BUG-015`).
- [ ] Configure Auth redirect URLs (`/auth/callback`, `/reset-password`).
- [ ] Run preflight `tests/db/bug007-order-migration-preflight.sql` before migration `20261226000003`.
- [ ] Apply all **16 migrations** in filename order (`20261203000001` through `20261227000002`).
- [ ] Run read-only `tests/db/bug017-reconciliation-audit.sql` and retain any findings.
- [ ] Verify private storage buckets (`student-verification-docs`, `assignment-submissions`, resumes) and RLS policies.

## 2. Razorpay (`EXT-RZP-1`, `EXT-RZP-2`)
- [ ] Configure `NEXT_PUBLIC_RAZORPAY_KEY_ID`, `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`.
- [ ] Verify test-mode hosted checkout & webhook delivery to `/api/v1/webhooks/razorpay`.
- [ ] Verify `GET /v1/orders?receipt=...` recovery behavior in test mode.
- [ ] Confirm duplicate capture produces reconciliation record with zero double enrollment.

## 3. Mux (`EXT-MUX-1`, `EXT-MUX-2`)
- [ ] Configure `MUX_TOKEN_ID`, `MUX_TOKEN_SECRET`, `MUX_WEBHOOK_SECRET`, `MUX_SIGNING_KEY_ID`, `MUX_SIGNING_PRIVATE_KEY`.
- [ ] Audit existing Mux assets to enforce `playback_policies: ["signed"]`.
- [ ] Verify signed playback succeeds for enrolled learners and expired tokens fail closed.

## 4. Resend & Notification Worker
- [ ] Configure `RESEND_API_KEY`, verified sender domain, `EMAIL_FROM_ADDRESS`.
- [ ] Configure `CRON_SECRET` and schedule periodic calls to `/api/internal/notifications/process`.
- [ ] Verify real email delivery changes outbox status from `skipped` to `accepted`.

## 5. Hosting & Proxy Security
- [ ] Set `TRUSTED_PROXY_PROVIDER` (`vercel` | `cloudflare` | `reverse_proxy`) and `TRUSTED_PROXY_HOPS` if applicable (`BUG-014`).
- [ ] Configure `UPSTASH_REDIS_REST_URL` & `UPSTASH_REDIS_REST_TOKEN` for distributed rate limiting.
- [ ] Confirm HTTPS-only custom domain, logging, alerting, and automated DB backups.
