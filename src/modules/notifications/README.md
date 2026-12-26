# Notifications Module

- **Purpose:** In-app notification center, header `NotificationBell`, platform-admin college-targeted broadcast (`BUG-034`), durable PostgreSQL outbox (`000005`–`000007`), reconciliation RPC (`20261227000001`), worker endpoint, and 15 transactional email templates.
- **Roles:** Authenticated users (own notifications), `college_admin` (own college broadcast), `platform_admin` / `super_admin` (global or targeted college broadcast).
- **UI Routes:** `/dashboard/notifications`.
- **API Routes:** `/api/v1/notifications/me`, `/api/v1/notifications/read`, `/api/v1/admin/notifications/announce`, `/api/internal/notifications/process`.
- **Tests:** `notifications.service.test.ts`, `notification-outbox.*.test.ts`, `notification-worker.*.test.ts`, `business-events.*.test.ts`.
