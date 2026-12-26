# Final Dependency Migration Summary

- **Upgrades:** `next` `15.5.31 -> 16.5.3`, `eslint-config-next` `15.5.31 -> 16.5.3`, `zod` `3.25.76 -> 4.6.7`, `vitest` `3.2.7 -> 5.1.2`, direct `esbuild@0.28.2`, direct `vite-node@6.0.0`.
- **Root-Cause Fixes (24 allowlisted files — see `FINAL_UPGRADE_MANIFEST.csv`):**
  - `eslint.config.mjs`: Native flat config (replaces `FlatCompat` circular JSON crash).
  - `tsconfig.json`: Next.js 16 `"jsx": "react-jsx"` + `.next/dev/types/**/*.ts`.
  - `api-response.test.ts`: Zod v4 default email error message (`"Invalid email address"`).
  - **All 8 React 19 ESLint errors resolved at root cause (0 errors, 0 warnings):**
    - `AssignmentSubmissionCard.tsx`: `delay = 0` timer instead of sync `setNowMs` in effect.
    - `InstructorAssignmentsPanel.tsx`: inline async `fetch` with `cancelled` guard in effect.
    - `InstructorCurriculumPanel.tsx`: inline async `fetch` with `seq` cancellation in effect.
    - `NotificationBell.tsx`: inline async `fetch` with `cancelled` guard in effect.
    - `LessonVideoPlayer.tsx`: `useSyncExternalStore` for `pipSupported`, `setResumeHint` in `.then`/`.catch`, `handleStreamUnavailable` callback, zero-param `loadMedia()`.
    - `PaidCourseCheckout.tsx`: moved `onEnrolledRef.current = onEnrolled` into `useEffect`.
  - **13 Playwright E2E specs:** Updated `.next/static/css` → `.next/static/chunks` (Next.js 16 Turbopack CSS output path).
- **Non-blocking Next.js 16 notice:** `src/middleware.ts` emits deprecation warning recommending `proxy.ts`. Authentication middleware was preserved intact and verified in E2E.
