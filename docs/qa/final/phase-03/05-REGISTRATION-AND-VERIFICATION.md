# Phase 03 - Registration and Email Verification

- **Schema & Service (Category B — `PASS`):** `registerSchema` enforces trimmed `fullName` (2–120), lowercased valid `email`, Indian mobile normalized to `+91XXXXXXXXXX`, and `strongPasswordSchema` (8–128, upper/lower/digit/special). Covered by `auth.schema.test.ts` and `auth.service.test.ts`.
- **Browser / API (Category C — `PASS`):** `/register` renders cleanly across all 10 viewports (320–1920px); password toggle works; invalid payloads return structured HTTP `400` Zod errors.
- **Live Registration & Email Confirmation (Category E — `BLOCKED`):** Genuine `supabase.auth.signUp`, confirmation email capture, clicking verification link to `/auth/callback`, and resend verification email delivery require a live Supabase Auth + Mailpit stack, which is unavailable locally (no Docker or Supabase CLI).
