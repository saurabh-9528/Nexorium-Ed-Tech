# Nexorium Ed Tech — Client Delivery Tracker

**Target Handover Deadline:** 27 December 2026  
**Last Updated:** 2026-12-27 (Batch 05 Complete)

| Track | Module / Scope | Local Code | DB / Unit / E2E | External / Staging | Delivery Status |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Phase 1** | Atomic payment settlement (`BUG-017`) | Done | 27/27 PG16 | Pending (`EXT-DB-1/2`, `EXT-RZP-1`) | Locally Ready |
| **Phase 1** | Razorpay checkout & verify (`BUG-001`) | Done | 51+ tests | Pending (`EXT-RZP-1`) | Locally Ready |
| **Phase 1** | Order idempotency & GAP-1/2/3 (`BUG-007`) | Done | 13/13 PG16 + 3 gap tests | Pending (`EXT-RZP-2`) | Locally Ready |
| **Phase 1** | Signed Mux playback (`BUG-016`) | Done | 12+ tests + E2E | Pending (`EXT-MUX-1/2`) | Locally Ready |
| **Phase 2** | Assignment deadlines & grading (`BUG-025/026/027`) | Done | 5/5 PG16 + E2E | Pending Staging | Locally Ready |
| **Phase 2** | Course authoring (`BUG-024`) | Done | 1/1 PG16 + E2E | Pending Staging | Locally Ready |
| **Phase 2** | Adaptive HLS & resume (`BUG-022`) | Done | 1/1 PG16 + E2E | Pending (`EXT-MUX-2`) | Locally Ready |
| **Batch 01** | Announcement permissions & EVT-014/035/036 (`BUG-029`) | Done | 5/5 unit | Pending Staging | Locally Ready |
| **Batch 01** | Project ownership (`BUG-037`) | Done | 4/4 unit | Pending Staging | Locally Ready |
| **Batch 01** | Trusted client metadata (`BUG-014`) | Done | 4/4 unit | Set `TRUSTED_PROXY_PROVIDER` | Locally Ready |
| **Batch 01** | Certificate verification availability (`BUG-019`) | Done | 3/3 unit + E2E | Pending Staging | Locally Ready |
| **Batch 01** | Notification reliability, 8 emails, bell UI (`BUG-032`) | Done | 26/26 PG16 + unit + recon RPC | Pending `RESEND_API_KEY` + decisions | Locally Ready |
| **Batch 01** | College onboarding follow-up (`P2-T06-F1`) | Done | E2E | Pending Staging | Locally Ready |
| **Batch 02** | P2/P3 catalog, careers, colleges, mobile nav, a11y, SEO sitemap, error propagation, role guards (21 newly resolved) | Done | **400 unique fresh tests** | Pending Staging | Partially Complete (6 open secondary UI/RPC items) |
| **Batch 03** | All 6 open defects (`BUG-030`, `BUG-040`, `BUG-041`, `BUG-044`, `BUG-045`, `BUG-049`) + `BUG-031`/`BUG-046` + atomic migration `20261227000002` | Done | **402 unique fresh tests** | Pending Staging | Locally Complete |
| **Batch 04** | Emerald/Stone design system, homepage & dashboard shell redesign, `BUG-034` college selector, `README.md` refresh (`BUG-002`), 10-viewport visual QA | Done | **404 unique fresh tests** | Pending Staging | Locally Complete |
| **Batch 04-C1** | 27-page inventory, 16/16 module READMEs (`BUG-050`), auth password toggle & branding, `DashboardShell` tile redesign & `/dashboard/admin/users` link, C1 screenshots | Done | **406 unique passing tests** | Pending Staging | Locally Complete |
| **Batch 05** | Final QA, portable CI (`.github/workflows/ci.yml`), 14 delivery reports, fresh 74/74 PG16 DB + double consecutive 57/57 Playwright E2E, `DEP-AUDIT-1` offline documentation | Done | **406 unique passing tests** (74 fresh DB + 2×57 fresh E2E) | Pending `EXT-*`, `DEP-AUDIT-1`, CI run, founder decisions | Locally Complete (Batch 06 not started) |
| **Batch 05-C1** | Dependency tree root-cause audit (`next@15.5.31` pins `postcss@8.4.31`), Zod v3/v4 `z.record` fix (2 sites), owner PS5.1 script `prepare-dependency-remediation.ps1` | Prep Done | Typecheck/lint/notification tests | Blocked on internet (`ENOTFOUND registry.npmjs.org`) | **D — Blocked by Network** (owner script ready) |
| **Batch 05-C1-F3** | Full Next 16 / Zod 4 / Vitest 5 / ESLint 16 / `esbuild` / `vite-node` isolated upgrade + 8/8 React lint fixes + 13 E2E Turbopack CSS fixes | Done (isolated) | **406/406 fresh PASS** (`0` lint errs/warns, `2×57` E2E, `74` PG16) | Owner runs `promote-dependency-upgrade.ps1` online | **B — Isolated Verified, Owner Install Required** |
| **QA-FIX-01** | Security headers (Report-Only CSP), `?next=` login redirect, `<main>`/`<h1>`/heading hierarchy, SEO metadata, `courses.db.test.ts` timeout, rate limiter caching/eviction, docs & `.env.example` sync | Done | **417 unique passing tests** (`286` unit + `74` PG16 + `2×57` E2E; `29/30` retests PASS) | CSP enforcement, online `npm ci` (`QA-BUG-011`), `EXT-*` gates | **Locally Complete (Pending PM Review)** |
| **QA-FIX-02** | Authenticated dashboard & API QA: `DashboardMobileNav` (`QA-BUG-014`), error headings (`QA-BUG-015`), placements prop cleanup (`QA-BUG-016`), 7-role `DashboardShell` harness, webhook `401` / playback `404`/`400` reconciliation | Done | **428 unique passing tests** (`297` unit + `74` PG16 + `2×57` E2E) | Staging Supabase Auth (no Docker/CLI locally), `EXT-*` gates | **Locally Complete — Real Auth Staging Pending** |

**Overall Client Handover Verdict:** **READY FOR STAGING DEPLOYMENT & EXTERNAL VERIFICATION** — Not yet authorized for production cutover until `EXT-*`, `DEP-AUDIT-1`, and founder decisions in `OUTSTANDING_REQUIREMENTS.md` are completed.
