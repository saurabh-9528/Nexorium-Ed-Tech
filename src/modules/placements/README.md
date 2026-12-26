# Placements Module

- **Purpose:** Campus placement opportunities, employer partner portal (`locationMode`, `allowedDegrees`, `minAcademicYear`, applicant review & resume URLs), and college placement summary.
- **Roles:** `student` (apply when verified), `partner` (own postings), `college_admin` (own college summary), `platform_admin` / `super_admin` (admin listing view).
- **UI Routes:** `/dashboard/placements`, `/dashboard/partner`.
- **API Routes:** `/api/v1/placements`, `/api/v1/placements/[opportunityId]/apply`, `/api/v1/college-admin/placements/summary`.
- **Tests:** `placements.service.test.ts`.
