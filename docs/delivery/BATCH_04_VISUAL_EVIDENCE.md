# Batch 04-C1 Visual Evidence Inventory

Screenshots captured via real Chromium Playwright runs against the built Next.js 15 app (synthetic / unconfigured-DB local environment, no real PII or credentials).

- `docs/delivery/evidence/batch-04/after/public/home-1440.png` — **Visually inspected** (Emerald/Stone redesign, sticky header, hero, 3-step guide, pillars, FAQ, CTA, footer)
- `docs/delivery/evidence/batch-04/after/mobile/home-360.png` — **Visually inspected** (clean stacked mobile layout, hamburger menu, zero horizontal overflow)
- `docs/delivery/evidence/batch-04/after/auth/login-1440.png` — Captured pre-C1
- `docs/delivery/evidence/batch-04/after/error-states/courses-unavailable-1440.png` — Captured
- `docs/delivery/evidence/batch-04/after/mobile/careers-375.png` — Captured
- `docs/delivery/evidence/batch-04-c1/auth/login-1440.png` — Fresh C1 with Emerald brand mark & password visibility toggle
- `docs/delivery/evidence/batch-04-c1/auth/register-1440.png` — Fresh C1 with Emerald brand mark & password visibility toggle
- `docs/delivery/evidence/batch-04-c1/mobile/login-360.png` — Fresh C1 mobile check (zero overflow)
- `docs/delivery/evidence/batch-04-c1/auth/forgot-password-360.png` — Fresh C1 mobile recovery form
- `docs/delivery/evidence/batch-04-c1/public/colleges-1440.png` — Fresh C1 colleges directory
- `docs/delivery/evidence/batch-04-c1/mobile/colleges-360.png` — Fresh C1 mobile colleges (zero overflow)
- `docs/delivery/evidence/batch-04-c1/error-states/verify-unavailable-1440.png` — Fresh C1 honest unavailable state (`BUG-018`)

*Note: Authenticated dashboard routes (`/dashboard/*`) redirect unauthenticated visitors to `/login`; harness/component screenshots from Phase 1/2 remain under `docs/remediation/phase-1/evidence/` and `docs/remediation/phase-2/evidence/`. Live authenticated role screenshots require staging Supabase Auth sessions.*
