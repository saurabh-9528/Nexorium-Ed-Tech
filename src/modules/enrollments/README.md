# Enrollments Module

- **Purpose:** Free enrollment, My Learning workspace, `hls.js` adaptive HLS video player with token renewal, and durable cross-device lesson progress resume (`20261226000004`).
- **Roles:** `student` (own enrollments & progress).
- **UI Routes:** `/dashboard/courses`.
- **API Routes:** `/api/v1/enrollments`, `/api/v1/enrollments/me`, `/api/v1/enrollments/[courseId]/lessons/[lessonId]/progress`.
- **Components:** `MyLearningWorkspace.tsx`, `LessonVideoPlayer.tsx`.
- **Tests:** `enrollments.service.test.ts`, `video-player-utils.test.ts`, `lesson-progress.db.test.ts`.
