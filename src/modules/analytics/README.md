# Analytics Module

- **Purpose:** Role-scoped learning, college, and platform analytics with strict error propagation.
- **Roles:** `student` (own learning metrics), `college_admin` (partner tenant), `platform_admin` / `super_admin` (platform or college). `instructor`, `mentor`, and `partner` receive `403 FORBIDDEN`.
- **UI Routes:** `/dashboard/analytics`.
- **API Routes:** `GET /api/v1/analytics/me`.
- **Services/Repos:** `analytics.service.ts`, `analytics.repository.ts`.
- **Tests:** `analytics.service.test.ts`, `analytics-rbac-b2.test.ts`.
