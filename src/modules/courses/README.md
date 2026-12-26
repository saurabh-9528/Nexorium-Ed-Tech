# Courses Module

- **Purpose:** Public course catalog with pagination/search/error recovery, course details, instructor studio, module/lesson authoring, and draft-to-publish lifecycle.
- **Roles:** Public (published catalog/detail), `instructor` (assigned courses), `platform_admin` / `super_admin`.
- **UI Routes:** `/courses`, `/courses/[slug]`, `/dashboard/instructor/courses`.
- **API Routes:** `/api/v1/courses`, `/api/v1/courses/[courseId]/*`, `/api/v1/courses/[courseId]/lessons/[lessonId]/playback`.
- **Tests:** `courses.service.test.ts`, `course-authoring.test.ts`, `protected-video-playback.test.ts`, `course-detail-checkout-ui.test.tsx`, `courses.db.test.ts`.
