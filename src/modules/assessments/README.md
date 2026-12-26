# Assessments Module

- **Purpose:** Course assignments, deadline enforcement, student submissions, private file attachments, and atomic instructor grading with legitimate zero-score support.
- **Roles:** `student` (own submissions/grades), `instructor` (owning course), `platform_admin` / `super_admin`.
- **API Routes:** `/api/v1/courses/[courseId]/assignments`, `/api/v1/assessments/[assignmentId]/*`, `/api/v1/assessments/submissions/[submissionId]/*`.
- **Services/Repos:** `assessments.service.ts`, `assessments.repository.ts`.
- **Tests:** `assignment-deadline.test.ts`, `student-grades-feedback.test.ts`, `instructor-assignment-management.test.ts`, `assessments.service.test.ts`, `assessments.db.test.ts`.
