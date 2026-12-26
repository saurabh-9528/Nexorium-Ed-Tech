# Projects Module

- **Purpose:** Collaborative team projects, project/milestone creation, verified-student join guard (`status === 'open'`), project-scoped ownership (`BUG-037`), and milestone submission/review notifications.
- **Roles:** Verified `student` (join open projects, submit work), assigned `mentor` / owning `instructor` / admin (create/review milestones).
- **UI Routes:** `/dashboard/projects`.
- **API Routes:** `/api/v1/projects`, `/api/v1/projects/[projectId]/join`, `/api/v1/projects/[projectId]/milestones`, `/api/v1/projects/milestones/[milestoneId]/*`.
- **Tests:** `projects.service.test.ts`, `project-ownership.test.ts`, `project-join-b2.test.ts`.
