# Authenticated Dashboard QA & Verification Evidence

**Date:** 2026-12-27  
**Project:** Nexorium Ed Tech (`feat/nexorium-platform-v1`)

---

## 1. Honest Verification Mode Separation

In accordance with strict delivery governance, no production authentication bypass was introduced and no login redirect was counted as dashboard verification.

| Role / Surface | Actual Authenticated Route (Live Session) | Mocked API / Component Harness | Unit / Service / PG16 DB Verified | Source Inspected | External Staging Verification |
| :--- | :--- | :--- | :--- | :--- | :--- |
| Public Pages (7 routes) | N/A (public) | N/A | Yes | Yes | Live DB content smoke check |
| Auth Pages (`/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-email`) | Redirect/UI verified | Yes (`batch04-c1-auth-and-public.spec.ts`) | Yes | Yes | Live Supabase Auth reset/confirm emails (`BUG-015`) |
| Student — Overview (`/dashboard`) | Auth-gated redirect verified | No live session | Yes | Yes (`DashboardShell.tsx` Batch 04-C1) | Pending staging account |
| Student — Onboarding (`/dashboard/onboarding`) | Auth-gated | Yes (`P2-T06` harness) | Yes (`BUG-046/047/048`) | Yes | Pending staging Storage upload |
| Student — My Learning & HLS Player (`/dashboard/courses`) | Auth-gated | Yes (`P2-T05-F1-C2..C5` HLS Chromium E2E) | Yes (PG16 `lesson-progress.db.test.ts`) | Yes | Pending `EXT-MUX-1/2` |
| Student — Certificates (`/dashboard/certificates`) | Auth-gated | No live session | Yes (`BUG-018/019/020/021`) | Yes | Pending staging issued cert |
| Student / All Auth — Notifications (`/dashboard/notifications`) | Auth-gated | Yes (`P2-T07` harness) | Yes (PG16 `notification-outbox`, `worker`, `business-events`) | Yes | Pending `RESEND_API_KEY` |
| Student / Instructor / Mentor — Projects (`/dashboard/projects`) | Auth-gated | No live session | Yes (`BUG-037/038/039/040`) | Yes | Pending staging account |
| Student / Instructor / Admin — Community (`/dashboard/community`) | Auth-gated | No live session | Yes (`BUG-029/030/031`) | Yes | Pending staging account |
| Instructor — Studio & Grading (`/dashboard/instructor/courses`) | Auth-gated | Yes (`P2-T03/T04` harness) | Yes (PG16 `courses.db`, `assessments.db`) | Yes | Pending staging account |
| Partner / Admin — Portal (`/dashboard/partner`) | Auth-gated | No live session | Yes (`BUG-041/042`) | Yes | Pending staging account |
| College Admin / Admin — Verifications (`/dashboard/admin/verifications`) | Auth-gated | No live session | Yes (PG16 `college-approval.db.test.ts`) | Yes | Pending staging account |
| Platform / Super Admin — Audit Logs (`/dashboard/admin/audit-logs`) | Auth-gated | No live session | Yes (`BUG-044`) | Yes | Pending staging account |
| Platform / Super Admin — Users (`/dashboard/admin/users`) | Auth-gated | No live session | Yes (`BUG-045`) | Yes | Pending staging account |

## 2. Existing Captured Screenshot Evidence

- `docs/delivery/evidence/batch-04/after/` — Public homepage, catalog unavailable state, careers mobile (`360px`–`1920px`).
- `docs/delivery/evidence/batch-04-c1/` — `login-1440.png`, `register-1440.png`, `login-360.png`, `forgot-password-360.png`, `colleges-1440.png`, `colleges-360.png`, `verify-unavailable-1440.png`.
- `docs/remediation/phase-1/evidence/P1-T02/` — 30 responsive mocked Razorpay checkout screenshots (`360px`–`1440px`).
- `docs/remediation/phase-1/evidence/P1-T03/` — 20 responsive playback screenshots.
- `docs/remediation/phase-2/` — Component/harness screenshots for `P2-T04`, `P2-T05-F1-C4`, `P2-T06`, `P2-T07`.

## 3. Staging Action Required

To obtain live authenticated browser screenshots across all 6 roles (`student`, `instructor`, `mentor`, `partner`, `platform_admin`, `super_admin`), provision synthetic non-production accounts in a staging Supabase project after applying all 16 migrations in order.
