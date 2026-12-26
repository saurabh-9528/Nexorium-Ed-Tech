# Students Module

- **Purpose:** 3-path Indian college onboarding (partner, non-partner, unlisted request), private ID-proof document upload, pending-review lock (`BUG-046`), rejection resubmission, and verification review queue.
- **Roles:** `student` (own profile/docs), `college_admin` (own partner college reviews), `platform_admin` / `super_admin`.
- **UI Routes:** `/dashboard/onboarding`, `/dashboard/admin/verifications`.
- **API Routes:** `/api/v1/students/me/*`, `/api/v1/admin/students/*`.
- **Tests:** `students.service.test.ts`.
