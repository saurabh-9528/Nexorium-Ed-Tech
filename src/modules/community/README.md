# Community Module

- **Purpose:** Global and course-scoped Q&A discussions, replies, moderation (`hide`/`restore`/`pin`/`unpin`/`lock`/`unlock`), and role-restricted announcements (`BUG-029`, `BUG-030`, `BUG-031`).
- **Roles:** Authenticated users (discussions), owning course `instructor` (course announcements & course moderation), `platform_admin` / `super_admin` (global announcements & moderation).
- **UI Routes:** `/dashboard/community`.
- **API Routes:** `/api/v1/community/posts`, `/api/v1/community/posts/[postId]`, `/api/v1/community/posts/[postId]/replies`, `/api/v1/community/posts/[postId]/moderate`.
- **Tests:** `community.service.test.ts`, `announcements-rbac.test.ts`, `community-qa-b3.test.ts`.
