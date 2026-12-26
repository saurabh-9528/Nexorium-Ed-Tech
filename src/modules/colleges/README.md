# Colleges Module

- **Purpose:** Pan-India college directory, partner approved-student whitelist rosters, unlisted college requests, and atomic approval RPC (`20261227000002`).
- **Roles:** Public (browse/search), `student` (submit unlisted request), `college_admin` (own partner roster), `platform_admin` / `super_admin` (approve/reject requests).
- **UI Routes:** `/colleges`, `/dashboard/admin/verifications`.
- **API Routes:** `/api/v1/colleges`, `/api/v1/colleges/requests`, `/api/v1/colleges/[collegeId]/approved-students`, `/api/v1/admin/colleges/requests/*`.
- **Tests:** `colleges.service.test.ts`, `college-approval.db.test.ts`.
