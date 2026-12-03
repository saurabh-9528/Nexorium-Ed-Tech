# System Architecture — Nexorium Ed Tech

## 1. Architectural Philosophy: Modular Monolith

Nexorium Ed Tech is designed as a **Modular Monolith** inside a single Next.js App Router codebase.

### Why Modular Monolith (and Why Not Microservices Initially)
- **Transactional Integrity:** Core workflows—such as verifying a student, enrolling them in a paid course, issuing a certificate, and recording an immutable audit log—require ACID transactions across related tables in PostgreSQL. Distributed sagas across microservices add failure modes and operational overhead without product benefit at this stage.
- **Zero-Trust Security Consistency:** A single server runtime paired with PostgreSQL Row Level Security (RLS) ensures one canonical RBAC guard and one database security boundary.
- **Deployment & Iteration Velocity:** Single CI/CD pipeline on Vercel, shared TypeScript types, and instant refactoring across domain interfaces.
- **Future Extraction Path:** Because every domain communicates strictly through exported `services/` interfaces and never crosses into another domain's `repositories/`, high-throughput modules (e.g., `notifications`, `analytics`, or video transcoding webhooks) can be extracted into standalone services later without rewriting business logic.

---

## 2. Strict Unidirectional Request Flow

Every HTTP API request and Next.js Server Action **must** follow this unidirectional pipeline. Skipping layers (e.g., calling a repository directly from an API route or trusting client-provided identity fields) is strictly prohibited.

```text
+-------------------------------------------------------------------+
| 1. App Router Page / API Route (/api/v1/*) / Server Action        |
|    - Parses HTTP request, cookies, headers                        |
|    - Enforces rate limiting (auth, verification, webhooks)        |
+-------------------------------------------------------------------+
                                  |
                                  v
+-------------------------------------------------------------------+
| 2. Zod Validation Layer (modules/<domain>/schemas/)               |
|    - Validates body, query params, and path params                |
|    - Rejects unknown/injected fields (e.g., role, user_id)        |
+-------------------------------------------------------------------+
                                  |
                                  v
+-------------------------------------------------------------------+
| 3. Server Auth & RBAC Guard (shared/auth/)                        |
|    - Verifies Supabase Auth session from HTTP-only cookie         |
|    - Loads canonical user_roles & verification_status from DB     |
|    - Enforces role permissions & multi-tenant college_id scope    |
+-------------------------------------------------------------------+
                                  |
                                  v
+-------------------------------------------------------------------+
| 4. Domain Service Layer (modules/<domain>/services/)              |
|    - Executes business rules & state-machine transitions          |
|    - Calls external adapters (Razorpay, Resend, Stream, AI)       |
|    - Emits audit_logs for sensitive mutations                     |
+-------------------------------------------------------------------+
                                  |
                                  v
+-------------------------------------------------------------------+
| 5. Repository Layer (modules/<domain>/repositories/)              |
|    - Parameterized queries via Supabase client                    |
|    - Maps DB rows to typed domain DTOs                            |
+-------------------------------------------------------------------+
                                  |
                                  v
+-------------------------------------------------------------------+
| 6. PostgreSQL with Row Level Security (RLS)                       |
|    - Final defense-in-depth enforcement of tenant & row access    |
+-------------------------------------------------------------------+
```

---

## 3. Repository Folder Structure Blueprint

```text
nexorium-ed-tech/
├── docs/
│   ├── architecture.md
│   ├── database-schema.md
│   ├── security.md
│   ├── roles-and-permissions.md
│   └── api-documentation.md
├── supabase/
│   ├── config.toml
│   └── migrations/                  # Versioned SQL migrations & RLS policies
├── src/
│   ├── app/                         # Next.js App Router (thin routing & layout shell)
│   │   ├── (auth)/                  # Login, register, password recovery routes
│   │   ├── (public)/                # Landing, public catalog, certificate verification
│   │   ├── (dashboard)/             # Role-scoped portals (student, college, partner, admin)
│   │   └── api/
│   │       └── v1/                  # Versioned REST API route handlers
│   ├── modules/                     # 16 isolated domain modules
│   │   ├── auth/
│   │   ├── users/
│   │   ├── colleges/
│   │   ├── students/
│   │   ├── courses/
│   │   ├── enrollments/
│   │   ├── assessments/
│   │   ├── projects/
│   │   ├── internships/
│   │   ├── placements/
│   │   ├── certificates/
│   │   ├── payments/
│   │   ├── community/
│   │   ├── notifications/
│   │   ├── admin/
│   │   └── analytics/
│   └── shared/                      # Cross-cutting infrastructure (no domain logic)
│       ├── auth/                    # Session resolver, RBAC guard, tenant context
│       ├── db/                      # Supabase server/admin clients & transaction helpers
│       ├── adapters/                # External provider interfaces & implementations
│       │   ├── payments/            # Razorpay adapter
│       │   ├── email/               # Resend adapter
│       │   ├── video/               # Cloudflare Stream / Mux adapter
│       │   └── ai/                  # Replaceable LLM provider adapter
│       ├── security/                # Rate limiter, magic-byte validator, HMAC verifier
│       ├── errors/                  # Safe AppError classes & HTTP error serializer
│       ├── validation/              # Shared Zod primitives (UUID, pagination, Indian phone)
│       └── ui/                      # shadcn/ui primitives & shared layout components
├── tests/                           # End-to-end (E2E) & cross-module integration tests
├── .env.example                     # Non-secret environment variable template
├── README.md
└── tsconfig.json                    # Strict TypeScript configuration
```

---

## 4. Domain Module Breakdown

Every module under `src/modules/<domain>/` strictly enforces the same 6-folder internal layout:

```text
src/modules/<domain>/
├── components/      # React UI components specific to this domain
├── services/        # Business logic, state transitions, authorization checks
├── repositories/    # Supabase/PostgreSQL data access (private to this module)
├── schemas/         # Zod input/output validation schemas
├── types/           # TypeScript interfaces, enums, and DTOs
└── __tests__/       # Unit & service-level tests
```

### Module Responsibilities

| Module | Core Responsibility |
| :--- | :--- |
| **`auth`** | Sign-up, sign-in, session refresh, password reset, email verification, and auth rate-limiting orchestration. |
| **`users`** | Base user `profiles`, `user_roles` management, account status, and profile updates. |
| **`colleges`** | Canonical pan-India college directory, partner status, domain email rules, `college_approved_students` whitelist imports, and `college_addition_requests` workflow. |
| **`students`** | `student_profiles` academic records, 3-path registration (`partner_college`, `non_partner_college`, `unlisted_college`), anti-spoofing verification engine, ID-proof upload, and rejection/resubmission flow. |
| **`courses`** | Course catalog, `course_modules`, `lessons`, pricing metadata, instructor assignment, and video asset binding. |
| **`enrollments`** | Course enrollment lifecycle, verification/payment gating, lesson progress tracking, and completion state. |
| **`assessments`** | `assignments`, `submissions` (private storage), deadline enforcement, rubric grading, and feedback. |
| **`projects`** | Collaborative `projects`, `project_members`, `project_milestones`, and mentor review workflows. |
| **`internships`** | Internship cohorts, `internships` records, mentor evaluation, and completion sign-off. |
| **`placements`** | Partner `job_postings`, eligibility matching (verified students, degree/year filters), and `applications` pipeline. |
| **`certificates`** | Tamper-evident `certificates` generation, unique verification hashes/codes, and public verification lookup. |
| **`payments`** | Server-side `payment_orders` creation, Razorpay checkout initialization, `payment_transactions` ledger, and idempotent webhook processing. |
| **`community`** | Moderated `community_posts` and `community_replies` scoped by course or campus/global channels. |
| **`notifications`** | In-app `notifications` feed and transactional email dispatch via the Resend adapter. |
| **`admin`** | Cross-cutting administrative workflows: student verification review queue, unlisted college approval, role assignment, and `audit_logs` querying. |
| **`analytics`** | Role-scoped metrics (platform-wide for `platform_admin`/`super_admin`, college-isolated for `college_admin`, cohort-scoped for `instructor`/`partner`). |

---

## 5. API & Adapter Boundaries for Scale

### Mobile App & Multi-Client Readiness
- **Versioned REST Contract (`/api/v1/*`):** All business mutations and queries are exposed via stateless JSON endpoints under `src/app/api/v1/`, rather than trapping logic inside React Server Components.
- **Auth Flexibility:** Web clients use HTTP-only secure cookies; future React Native / mobile clients can authenticate via `Authorization: Bearer <supabase_jwt>` against the exact same `/api/v1/*` handlers and RBAC guards.
- **DTO Isolation:** Repositories return internal row shapes; Services map them to stable API DTOs so database refactors do not break mobile clients.

### Replaceable External Adapters (`src/shared/adapters/`)
External vendors are hidden behind TypeScript interfaces so providers can be swapped without touching domain services:

| Capability | Interface | Initial Adapter | Swap / Future Options |
| :--- | :--- | :--- | :--- |
| **Payments** | `PaymentGatewayAdapter` | Razorpay | Stripe, Cashfree |
| **Transactional Email** | `EmailAdapter` | Resend | AWS SES, Postmark |
| **Video Streaming** | `VideoStreamAdapter` | Cloudflare Stream / Mux | Bunny Stream, AWS MediaConvert |
| **AI Services** | `AIProviderAdapter` | Replaceable LLM interface | Gemini API, OpenAI, Anthropic |

All adapter secrets remain strictly on the server and are never imported into Client Components.
