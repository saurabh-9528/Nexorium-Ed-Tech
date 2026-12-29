# Phase 03 - Login and Logout

- **Unit / Service (Category B — `PASS`):** `loginSchema`, `loginUser` (including suspended/inactive account rejection + signOut + 403), `logoutUser` (audit log + `signOut`), and `resolveSafeRedirectPath` all pass inside `src/modules/auth/__tests__/`.
- **Browser (Category C — `PASS`):** `/login` renders cleanly across all 10 viewports; password visibility toggle passes (`batch04-c1-auth-and-public.spec.ts`); invalid auth payloads return HTTP `400`.
- **Live Browser Login & Logout (Category E — `BLOCKED`):** Genuine sign-in, reload persistence, multi-tab logout sync, and back-button behavior after logout require live Supabase Auth (unavailable locally).
