# Auth Module

- **Purpose:** Registration, login, logout, password recovery/reset, email verification, RBAC guard (`requireAuth`/`requireRole`), and trusted client metadata extraction (`BUG-014`).
- **Roles:** All 7 canonical roles stored authoritatively in `public.user_roles`.
- **UI Routes:** `/login`, `/register`, `/forgot-password`, `/reset-password`, `/verify-email`.
- **API Routes:** `/api/v1/auth/*`, `/auth/callback`.
- **Components:** `LoginForm.tsx`, `RegisterForm.tsx`, `ForgotPasswordForm.tsx`, `ResetPasswordForm.tsx`, `VerifyEmailCard.tsx`, `LogoutButton.tsx`.
- **Tests:** `auth.schema.test.ts`, `auth.service.test.ts`, `auth-guard.service.test.ts`.
