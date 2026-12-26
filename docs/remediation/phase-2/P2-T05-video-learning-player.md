# P2-T05 — Student Video Learning Player & Curriculum Experience (BUG-022)

- **Phase:** 2 — High Priority Bug Resolution (Fast-Track)
- **Task ID:** P2-T05
- **Bug ID:** BUG-022
- **Priority:** P2 — Medium (Deferred from Phase 1)
- **Branch / HEAD:** `feat/nexorium-platform-v1` @ `5623f4087a1ccd3fb2e5148e24cb954eb1c387a2`
- **Status:** **LOCALLY RESOLVED — Adaptive HLS library & live Mux staging verification pending**
- **Production Readiness:** NOT READY / Production deployment NOT AUTHORIZED

## 1. Root Cause & Scope

`LessonVideoPlayer.tsx` previously rendered only a bare native `<video controls>` tag with no custom accessible control bar, keyboard shortcuts, buffering indicator, playback speed selector, or resume-position preservation across token renewals. `MyLearningWorkspace.tsx` previously stacked all lesson players vertically at once with no active-lesson focus, Previous/Next navigation, curriculum sidebar, or progress bar.

Zero external npm packages were installed (offline sandbox). Instead, the player uses genuine native `HTMLMediaElement`, `Fullscreen`, and conditional `Picture-in-Picture` APIs with **zero fake controls**.

## 2. Implemented Features

### `src/modules/enrollments/components/LessonVideoPlayer.tsx`
- Real controls bound directly to the `<video>` element: Play/Pause, Seek bar, real `MM:SS` / `H:MM:SS` time display, Volume slider & Mute/Unmute, Playback speed (`0.5×`–`2×`), Fullscreen toggle, conditional Picture-in-Picture toggle (rendered only when `document.pictureInPictureEnabled`), Buffering indicator (`onWaiting`/`onPlaying`).
- Keyboard shortcuts when focused: `Space`/`k` play-pause, `ArrowLeft`/`ArrowRight` ±5s, `m` mute, `f` fullscreen.
- **BUG-016 protected playback preserved:** On-demand `GET /api/v1/courses/[courseId]/lessons/[lessonId]/playback` (`cache: "no-store"`), fail-closed `503` handling, no unsigned fallback, no raw URLs/tokens displayed or persisted.
- **Resume-position preservation:** Saves position at bounded 5s intervals, on pause, before expiry/renewal, and on unmount to `sessionStorage` (`nx_lesson_pos:${courseId}:${lessonId}` — numeric seconds only, never signed URLs/tokens). Restores playback position on `loadedmetadata` after `Renew Playback`. Never auto-marks lessons complete.

### `src/modules/enrollments/components/MyLearningWorkspace.tsx`
- Focused single active lesson panel (only one video player mounted at a time; `key={`${course.id}:${activeLesson.id}`}` cleans up cleanly on lesson switch).
- Course progress bar + percentage badge + Claim Certificate button (unchanged policy).
- Curriculum sidebar with module/lesson hierarchy, active highlight, type icons (`video`/`article`/`resource`), and completed indicators.
- Previous / Next lesson navigation, article Markdown/notes rendering, `Mark Complete` button, and all existing P2-T01/P2-T02 `AssignmentSubmissionCard` functionality preserved untouched.

## 3. Unsupported Provider Features (Honestly Deferred)
- Adaptive HLS quality switching (`hls.js` / `@mux/mux-player-react`), Mux thumbnails/storyboards, and Mux-hosted captions require installing an external HLS package (unavailable in offline sandbox) and live Mux-signed assets on staging. No fake quality or captions controls were rendered.

## 4. Verification Results

| Check | Result | Exit Code |
| :--- | :--- | :--- |
| `npm run typecheck` | Passed | `0` |
| `npm run lint` | Passed | `0` |
| `npm test` (DB env unset) | `38 passed \| 5 skipped (43)` files; `216 passed \| 46 skipped (262)` tests | `0` |
| Clean `npm run build` | Passed; `62/62` static pages generated | `0` |
| `npm run test:e2e` | `42 passed (55.6s)`, natural exit, `LISTENING_3000=0` (uses real Chromium-generated WebM clip via `canvas.captureStream` + `MediaRecorder`) | `0` |
| DB regression suites | Preserved at `46/46` from P2-T04 (no DB/repository changes in P2-T05; deferred to P2-T12) | N/A |

**Total unique passing tests:** **`304`** (`216` regular + `46` real PG DB baseline preserved + `42` Playwright E2E; up from `297`, `+7` new tests: `+2` unit + `+5` E2E).

## 5. Visual Evidence

Screenshots saved under `docs/remediation/phase-2/evidence/P2-T05/`:
- `player-360.png`
- `player-375.png`
- `player-768.png`
- `player-1024.png`
- `player-1440.png`

Visually inspected `player-360.png` and `player-1440.png` — real synthetic WebM video frame rendered inside the 16:9 container with crisp dark control bar, progress bar, curriculum sidebar, and zero horizontal overflow.

## 6. Files Created & Modified
- **Modified:** `src/modules/enrollments/components/LessonVideoPlayer.tsx`, `src/modules/enrollments/components/MyLearningWorkspace.tsx`, `docs/remediation/ISSUE_TRACKER.md`
- **Created:** `src/modules/enrollments/__tests__/video-player-utils.test.ts`, `tests/e2e/video-learning-player.spec.ts`, `docs/remediation/phase-2/P2-T05-video-learning-player.md`, `docs/remediation/phase-2/evidence/P2-T05/player-*.png`
