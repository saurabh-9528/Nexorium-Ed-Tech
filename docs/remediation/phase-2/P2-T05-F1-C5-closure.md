# P2-T05-F1-C5 — Final BUG-022 Local Closure Summary

- **Phase:** 2 — High Priority Bug Resolution
- **Task ID:** P2-T05-F1-C5 (Parent: P2-T05-F1)
- **Bug ID:** BUG-022
- **Branch / HEAD:** `feat/nexorium-platform-v1` @ `5623f4087a1ccd3fb2e5148e24cb954eb1c387a2`
- **Verdict:** **`A. LOCALLY COMPLETE — EXTERNAL STAGING PENDING`** (with `TC-002` Safari native HLS noted as platform-specific)
- **Production Readiness:** NOT READY / Production deployment NOT AUTHORIZED

## 1. Confirmed Defect Found & Fixed in C5

- **Token Renewal Position Clobbering (`LessonVideoPlayer.tsx`):** When `adaptive-hls-renewal.spec.ts` (`TC-030`) executed against a real expiring token (`3.5s`), an implicit `persistPosition(0)` triggered during remount/expiry overwrote the valid saved `9s` position with `0` in `resumeTargetRef` and `sessionStorage`, causing renewed playback to restart at `0:00`.
- **Fix:**
  1. Added `allowZero = false` guard to `persistPosition(seconds, force, allowZero)` so an implicit `0` never clobbers a positive `resumeTargetRef.current` (only explicit `handleSeek(0)` and `onEnded` pass `allowZero = true`).
  2. Passed official `hls.js` `startPosition` (`resumeTargetRef.current > 0 ? resumeTargetRef.current : -1`) into `new Hls(...)`.
- **Verified:** `TC-030` (`tests/e2e/adaptive-hls-renewal.spec.ts`) passed — renewed stream restored directly between `8s` and `11s`.

## 2. Exact `TC-001`..`TC-060` Reconciliation

Verified directly against `P2-T05-F1-C2-test-evidence.csv` (which contained `43` PASS + `17` SOURCE INSPECTION ONLY; C4 upgraded `7`, C5 upgraded `1` `TC-030`):
- **`PASS BY EXECUTION`: `51`**
- **`SOURCE INSPECTION ONLY`: `9`** (`TC-002` Safari native HLS, `TC-020` buffering spinner, `TC-036` concurrent row update, `TC-045` poster fallback, `TC-050` rapid lesson switch cleanup, `TC-051` unmount cleanup, `TC-052` stale fetch abort, `TC-053` account switching safety, `TC-054` offline sessionStorage fallback)
- **`FAILED` / `BLOCKED`: `0`**

Both requested CSV deliverables now exist:
- `docs/remediation/phase-2/P2-T05-F1-C4-test-evidence.csv` (60 rows: `TC-001`..`TC-060`)
- `docs/remediation/phase-2/P2-T05-F1-C4-acceptance-matrix.csv` (25 rows: `AC-01`..`AC-25`)

## 3. Progress Persistence Honesty

- `tests/e2e/adaptive-hls-resume.spec.ts` uses an **in-memory mocked `/progress` API** between two isolated browser contexts (`ctxA` / `ctxB`, zero shared `sessionStorage`) to verify client resume UI + `currentTime` restoration.
- `src/modules/enrollments/__tests__/lesson-progress.db.test.ts` verifies the **real `enrollments.service.ts` functions against disposable PostgreSQL 16 + migration `20261226000004`** (using a PG substitute repository matching `SupabaseEnrollmentsRepository`'s exact SQL predicates).
- Live Supabase Auth/PostgREST staging verification remains pending.

## 4. Fresh Verification Results

| Check | Result | Exit Code |
| :--- | :--- | :--- |
| `npm run typecheck` | Passed | `0` |
| `npm run lint` | Passed (0 errors, 0 warnings) | `0` |
| `npm test` (DB env unset) | `39 passed \| 6 skipped (45)` files; `221 passed \| 47 skipped (268)` tests | `0` |
| Clean `npm run build` | Passed; `62/62` static pages generated | `0` |
| `npm run test:e2e` | `51 passed (1.2m)`, natural exit, `LISTENING_3000=0` | `0` |
| Disposable PG16 DB suite | Preserved at `47/47` from C4 (0 DB/migration changes in C5; not double-counted) | N/A |

**Total unique passing tests:** **`319`** (`221` regular + `47` PG16 DB baseline + `51` Playwright E2E; `+1` new renewal E2E test over `318`).

## 5. Preserved External Follow-Ups

- `EXT-MUX-1`, `EXT-MUX-2` (live Mux-hosted signed HLS playback, captions, thumbnails & expiry on staging)
- `BUG-032` / `P2-T07-F1` (notification event wiring & durable retry queue)
- `DEP-AUDIT-1` (6 npm audit findings; no `--force`)
- `EXT-RZP-1/2`, `EXT-DB-1/2`, `EXT-PROD-1`, `P1-T01-CI`, `BUG-007-GAP-1..3`, and Phase 2 staging checks
