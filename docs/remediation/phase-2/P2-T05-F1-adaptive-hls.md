# P2-T05-F1 — Adaptive HLS & Durable Resume Watching (BUG-022)

- **Phase:** 2 — High Priority Bug Resolution
- **Task ID:** P2-T05-F1 (Parent: P2-T05)
- **Bug ID:** BUG-022
- **Priority:** P1 — High
- **Branch / HEAD:** `feat/nexorium-platform-v1` @ `5623f4087a1ccd3fb2e5148e24cb954eb1c387a2`
- **Status:** **PARTIALLY IMPLEMENTED / BLOCKED (DEPENDENCY LIMITATION)** — Durable cross-device resume, captions, poster & native HLS detection implemented and locally verified; **`hls.js` install & `ffmpeg` multi-variant HLS fixture blocked offline**
- **Production Readiness:** NOT READY / Production deployment NOT AUTHORIZED

## 1. Exact Dependency & Environment Block

- `npm install hls.js --dry-run` failed inside the offline sandbox with:
  `npm error code ENOTFOUND — getaddrinfo ENOTFOUND registry.npmjs.org`
- `ffmpeg` is not installed (`NO_FFMPEG`).
- Consequently, we did **not** fake adaptive HLS or quality switching controls, and did **not** treat WebM playback as evidence of multi-variant HLS streaming.

## 2. Completed & Locally Verified Work

### Durable Cross-Device Resume Watching
- **Forward migration:** `supabase/migrations/20261226000004_bug022_lesson_progress_resume.sql`
  - Adds `last_position_seconds numeric(10,2) NOT NULL DEFAULT 0 CHECK (last_position_seconds >= 0)` and `updated_at timestamptz NOT NULL DEFAULT now()` to `public.lesson_progress` with `trg_lesson_progress_updated_at`.
  - Preserves all historical migrations, rows, `is_completed`, `completed_at`, foreign keys, and RLS. Never stores signed playback URLs or tokens.
- **API:** `GET` & `PUT /api/v1/enrollments/[courseId]/lessons/[lessonId]/progress` (`Cache-Control: private, no-store`, strict Zod validation `0 <= positionSeconds <= 86400`, server-derived `userId`, enrollment + lesson-to-course checks).
- **Repository & Service:** `getLessonProgress`, `saveLessonPosition`, `getLessonPlaybackProgress`, `saveLessonPlaybackPosition` — updates existing rows without ever resetting `is_completed` / `completed_at` and never auto-completes lessons.
- **Player (`LessonVideoPlayer.tsx`):** Loads server resume position on mount (with account-safe `sessionStorage` offline fallback), saves at bounded 15s intervals during playback + forced on pause/expiry/unmount (`keepalive: true`), preserves position across `Renew Playback`, adds optional WebVTT `<track>` caption selector (`Off` + available tracks, hidden when empty), optional `posterUrl`, and explicit native-HLS fallback message when a `.m3u8` URL cannot play without `hls.js`.

## 3. Quality Gate Results

| Check | Result | Exit Code |
| :--- | :--- | :--- |
| `npm run typecheck` | Passed | `0` |
| `npm run lint` | Passed | `0` |
| `npm test` (DB env unset) | `39 passed \| 6 skipped (45)` files; `221 passed \| 47 skipped (268)` tests | `0` |
| Clean `npm run build` | Passed; `62/62` static pages generated; new `/progress` API compiled | `0` |
| `npm run test:e2e` | `46 passed (59.7s)`, natural exit, `LISTENING_3000=0` | `0` |
| Disposable PostgreSQL 16 DB suite (11 migrations) | `6 passed (6)` files; `47 passed (47)` tests (`40` payment + `5` assessment + `1` course + `1` durable `lesson_progress`) in `63.25s`; cluster stopped & deleted | `0` |

**Total unique passing tests:** **`314`** (`221` regular + `47` real PG DB + `46` Playwright E2E; up from `312`, `+2` new tests). Skipped DB tests in `npm test` are not double-counted.

## 4. Remaining Work Before Full BUG-022 Closure

1. In a networked environment, install `hls.js` (`npm install hls.js`) and wire dynamic client-only `Hls.isSupported()` attachment + real quality level selector (`Auto` + actual manifest levels).
2. Generate or host a real multi-variant synthetic `.m3u8` + `.ts`/`.m4s` HLS fixture (with English/Hindi WebVTT tracks) via `ffmpeg` and verify real adaptive HLS playback, seeking, and quality switching in Playwright.
3. Complete live Mux-hosted signed playback, captions, thumbnails/storyboards, and token-expiry verification on staging (`EXT-MUX-1`, `EXT-MUX-2`).
