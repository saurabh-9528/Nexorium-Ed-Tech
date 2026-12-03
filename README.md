# Nexorium Ed Tech

**Nexorium Ed Tech** is a commercial, pan-India educational technology and career-readiness platform designed to connect students across every Indian college and university with structured learning, real-world projects, internships, and placement opportunities—under strict multi-tenant security and zero-trust verification.

---

## Core Problem Solved

India's higher-education ecosystem spans tens of thousands of universities, autonomous institutes, and affiliated colleges, creating fragmented access to industry-aligned skills, verified project portfolios, and employer pipelines:

1. **Fragmented College Connectivity:** Most EdTech platforms restrict institutional features to a handful of partner campuses, leaving students at non-partner or unlisted regional colleges without structured mentorship, internships, or placement visibility.
2. **Unverified Academic Claims:** Self-declared college names and degrees are easily spoofed. Employers and partner institutions require cryptographically or administratively verified student credentials without leaking sensitive student PII.
3. **Disconnected Learning-to-Career Lifecycle:** Learning management (courses/assessments), team project execution, internship tracking, and placement applications typically live in separate tools, breaking continuity between skill acquisition and hiring.

**Nexorium Ed Tech** solves this with a unified, modular monolith platform supporting **three pan-India student onboarding paths** (Partner College, Non-Partner College, and Unlisted College Request), **multi-layered anti-spoofing verification**, **college-isolated administrative tenants**, and an **end-to-end learning, project, internship, and placement pipeline**.

---

## Platform Capabilities (14 Core Features)

1. **Authentication & Session Security:** Supabase Auth with HTTP-only secure cookies, MFA-ready architecture, account recovery, and rate-limited auth/verification endpoints.
2. **User Identity & Multi-Role RBAC:** Strict server-enforced Role-Based Access Control across 7 roles (`super_admin`, `platform_admin`, `college_admin`, `instructor`, `mentor`, `student`, `partner`).
3. **Pan-India College Directory & Onboarding:** Canonical college registry (AICTE/UGC/state/district metadata) with an administrative review workflow for student-submitted unlisted colleges.
4. **Student Academic Profiling & Anti-Spoofing Verification:** Comprehensive academic profiles (state, district, university, college, degree, course, department, year, semester, roll number) verified via institutional domain email match, college-approved student whitelist, or private ID-proof document review with rejection reason and resubmission support.
5. **Course Catalog & Content Delivery (LMS):** Structured courses, modules, and lessons with support for video streaming adapters (Cloudflare Stream / Mux) and cohort-based or self-paced access.
6. **Enrollments & Progress Tracking:** Course enrollment lifecycle, lesson completion tracking, and prerequisite/verification-state gating.
7. **Assessments & Grading:** Assignments, quizzes/evaluations, private file submissions, rubric grading, and instructor feedback.
8. **Collaborative Projects & Milestones:** Team-based real-world projects with member roles, milestone tracking, and mentor reviews.
9. **Internships Management:** Structured internship programs, mentor assignments, milestone evaluations, and completion tracking.
10. **Placements & Employer Pipeline:** Partner-published job postings, eligibility filtering, student applications, and status tracking.
11. **Verifiable Certificates:** Tamper-evident certificate issuance with unique verification codes and public verification endpoints.
12. **Payments & Invoicing:** Server-side order creation, Razorpay checkout integration, HMAC-SHA256 webhook signature verification, and idempotent transaction recording.
13. **Community & Peer Discussion:** Moderated course and campus discussion posts, replies, and reporting workflows.
14. **Notifications, Admin Governance & Analytics:** In-app and transactional email notifications (Resend), immutable `audit_logs` for sensitive actions, and role-scoped analytics.

---

## Tech Stack

| Layer | Technology |
| :--- | :--- |
| **Framework** | Next.js (App Router), React, TypeScript (`strict: true`) |
| **Styling & UI** | Tailwind CSS, shadcn/ui, Lucide Icons |
| **Validation** | Zod (request, schema, and environment validation) |
| **Database & Backend** | PostgreSQL via Supabase (Database, Auth, Private Storage, RLS) |
| **Hosting & CI/CD** | Vercel, GitHub |
| **Observability** | Sentry (error tracking), PostHog (product analytics) |
| **Planned Adapters** | Razorpay (payments), Resend (transactional email), Cloudflare Stream / Mux (video), Replaceable AI Providers |

---

## Architecture Summary

Nexorium Ed Tech is built as a **Modular Monolith** within a single Next.js App Router codebase. Domain logic is strictly isolated under `src/modules/<domain>/`, where every domain maintains internal boundaries across:

- `components/` — Domain-specific UI components
- `services/` — Business logic, orchestration, and RBAC/state enforcement
- `repositories/` — Data access layer interacting with PostgreSQL (via Supabase)
- `schemas/` — Zod validation schemas
- `types/` — Domain TypeScript interfaces and types
- `__tests__/` — Unit and integration tests

All requests follow a strict unidirectional pipeline:
`App Router / API Route -> Zod Validation -> Server Auth & RBAC Guard -> Domain Service -> Repository -> PostgreSQL (RLS)`

Cross-domain communication occurs exclusively through exported service interfaces—never by importing another module's internal repository or bypassing RLS.

---

## Documentation Index

| Document | Purpose |
| :--- | :--- |
| [Architecture](docs/architecture.md) | Modular monolith design, request pipeline, folder blueprint, module breakdown, and external adapter boundaries. |
| [Database Schema](docs/database-schema.md) | PostgreSQL + Supabase conventions, complete table/column/index specifications, and Mermaid ERD. |
| [Security](docs/security.md) | Zero-trust policy, auth/session hardening, RLS isolation, anti-spoofing, file upload validation, Razorpay HMAC, and audit hygiene. |
| [Roles & Permissions](docs/roles-and-permissions.md) | Scope for all 7 roles, full RBAC matrix, multi-tenant college isolation, and verification-state access rules. |
| [API Documentation](docs/api-documentation.md) | `/api/v1/*` REST conventions, envelopes, rate limits, and endpoint specifications across all domains. |

---

## Environment Setup (No Secrets Committed)

Nexorium Ed Tech uses environment variables validated at startup via Zod. **Never commit `.env`, `.env.local`, or any secret keys to version control.**

1. Copy the template file once created in Phase 1:
   ```bash
   cp .env.example .env.local
   ```
2. Populate required variables in `.env.local`:
   - `NEXT_PUBLIC_SUPABASE_URL` — Public Supabase project URL
   - `NEXT_PUBLIC_SUPABASE_ANON_KEY` — Public Supabase anonymous key (safe for browser, constrained by RLS)
   - `SUPABASE_SERVICE_ROLE_KEY` — **Server-only** privileged key (never prefix with `NEXT_PUBLIC_`, never expose to client bundles)
   - `RAZORPAY_KEY_ID` / `RAZORPAY_KEY_SECRET` / `RAZORPAY_WEBHOOK_SECRET` — **Server-only** payment credentials
   - `RESEND_API_KEY` — **Server-only** email adapter key
   - `SENTRY_DSN` / `NEXT_PUBLIC_POSTHOG_KEY` — Observability keys
3. Verify `.gitignore` excludes `.env*` (except `.env.example`).

---

## Quality & Git Workflow Standards

- **TypeScript Strict Mode:** `"strict": true`, `"noUncheckedIndexedAccess": true`, zero `any` types in production code.
- **Validation Everywhere:** Every API route and server action must validate inputs with Zod before touching services or databases.
- **Security-First Reviews:** Any change to `repositories/`, `supabase/migrations/`, or auth guards requires explicit verification of RBAC and PostgreSQL RLS policies.
- **Branching & Commits:**
  - `main` — Production-ready, protected branch (requires PR, passing CI checks, and review).
  - `feat/<domain>-<short-desc>`, `fix/<domain>-<short-desc>`, `docs/<short-desc>` — Feature/fix branches.
  - Conventional Commits (`feat:`, `fix:`, `docs:`, `chore:`, `security:`, `test:`).
- **Pre-Merge Gates:** Typecheck (`tsc --noEmit`), linter, unit/integration tests in `src/modules/<domain>/__tests__/`, and schema migration checks must pass in CI before merge.
