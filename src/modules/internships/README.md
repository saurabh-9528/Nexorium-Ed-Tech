# Internships Module

- **Purpose:** Public career discovery (independent internship/placement loading via `Promise.allSettled`), student eligibility checks, and opportunity application lifecycle.
- **Roles:** Public (browse), verified `student` (apply), `partner` (own opportunities), `platform_admin` / `super_admin`.
- **UI Routes:** `/careers`, `/dashboard/internships`.
- **API Routes:** `/api/v1/internships`, `/api/v1/internships/[opportunityId]/apply`, `/api/v1/partner/*`.
- **Tests:** `eligibility.service.test.ts`.
