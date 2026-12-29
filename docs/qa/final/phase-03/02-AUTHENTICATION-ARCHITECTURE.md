# Phase 03 - Authentication Architecture

| Flow | Frontend | Schema | API Route | Service / Supabase Method | Cookie / Redirect |
|---|---|---|---|---|---|
| Registration | `RegisterForm.tsx` (`/register`) | `registerSchema` (fullName, email, Indian mobile `+91`, strongPassword) | `POST /api/v1/auth/register` | `registerUser` -> `supabase.auth.signUp` | Redirects to `/auth/callback?next=/dashboard` via email |
| Email Verification | `VerifyEmailCard.tsx` (`/verify-email`) | `resendVerificationSchema` | `POST /api/v1/auth/resend-verification`, `GET /auth/callback` | `resendVerificationEmail` -> `supabase.auth.resend`; `exchangeCodeForSession` | Redirects to `nextPath` or `/login?error=auth_callback_failed` |
| Login | `LoginForm.tsx` (`/login`) | `loginSchema` | `POST /api/v1/auth/login` | `loginUser` -> `signInWithPassword` + suspended check + audit | Sets SSR cookies via `cookies()`; safe `?next=` via `resolveSafeRedirectPath` |
| Session Validation & Refresh | All matched routes | N/A | `src/proxy.ts` | `supabase.auth.getUser()` (never `getSession()`) | Mutates `request.cookies` & propagates to `NextResponse.next` and `NextResponse.redirect` (BUG-005) |
| Logout | `LogoutButton.tsx` | N/A | `POST /api/v1/auth/logout` | `logoutUser` -> `getUser()` + `signOut()` + audit | Clears session cookies |
| Password Recovery | `ForgotPasswordForm.tsx` (`/forgot-password`) | `recoverPasswordSchema` | `POST /api/v1/auth/recover` | `requestPasswordRecovery` -> `resetPasswordForEmail` | Anti-enumeration generic message; callback to `/reset-password` |
| Password Reset | `ResetPasswordForm.tsx` (`/reset-password`) | `updatePasswordSchema` | `POST /api/v1/auth/update-password` | `requireAuth()` + `updatePassword` -> `supabase.auth.updateUser` | Requires valid authenticated recovery session |
| Session Info | Dashboard/API consumers | N/A | `GET /api/v1/auth/me` | `requireAuth()` | Returns 401 when unauthenticated |
