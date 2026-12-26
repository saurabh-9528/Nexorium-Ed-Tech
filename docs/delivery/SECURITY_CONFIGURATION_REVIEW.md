# Defensive Security & Configuration Review (Batch 05)

- **Hardcoded developer paths:** Scanned `src/` and `tests/` for `C:\Users\karti` / `OneDrive\Documents` — **0 matches found**.
- **Server-only credentials:** `SUPABASE_SERVICE_ROLE_KEY`, `RAZORPAY_KEY_SECRET`, `RAZORPAY_WEBHOOK_SECRET`, `MUX_SIGNING_PRIVATE_KEY`, `RESEND_API_KEY`, `CRON_SECRET` are strictly server-only (never prefixed `NEXT_PUBLIC_`).
- **Client IP trust (`BUG-014`):** Centralized `extractTrustedRequestMeta` fails closed (`null`) in production unless `TRUSTED_PROXY_PROVIDER` is explicitly configured.
- **Certificate verification (`BUG-019`):** Code-hash scoped rate limiter prevents global denial when IP metadata is absent; distinct error states prevent outages appearing as invalid credentials.
- **RBAC & ownership:** Server-side checks enforced on announcements (`BUG-029`), projects (`BUG-037`, `BUG-038`), course Q&A (`BUG-030`), analytics (`BUG-036`), and admin role/status management (`BUG-045`).
- **Database RPC security:** All `SECURITY DEFINER` RPCs (`process_razorpay_payment_webhook`, `reconcile_missing_notification_intents`, `approve_college_addition_request`, `claim_notification_outbox_batch`, recipient RPCs) use `SET search_path = ''` and `REVOKE ALL ... FROM PUBLIC, anon, authenticated; GRANT EXECUTE ... TO service_role;`.
- **Error sanitization:** Public API routes return structured JSON errors via `formatSafeError` with zero raw SQL/stack traces exposed.
