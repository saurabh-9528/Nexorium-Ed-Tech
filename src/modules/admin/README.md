# Admin Module

- **Purpose:** Platform governance, security audit log inspection, and user/role administration.
- **Roles:** `super_admin` (full access), `platform_admin` (operational; cannot view `super_admin` audit actions or assign `super_admin`).
- **UI Routes:** `/dashboard/admin/audit-logs`, `/dashboard/admin/users`, `/dashboard/admin/verifications`.
- **API Routes:** `GET /api/v1/admin/audit-logs`, `POST /api/v1/admin/users/[userId]/roles`, `PATCH /api/v1/admin/users/[userId]/status`.
- **Components:** `AuditLogsView.tsx` (paginated/filterable), `AdminUsersWorkspace.tsx`.
- **Services/Repos:** `admin.service.ts`, `admin.repository.ts`.
- **Tests:** `admin.service.test.ts`.
