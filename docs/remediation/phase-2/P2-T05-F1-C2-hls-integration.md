# P2-T05-F1-C2 — Adaptive HLS Integration & Real Multi-Variant Verification (BUG-022)

- **Phase:** 2 — High Priority Bug Resolution
- **Task ID:** P2-T05-F1-C2 (Parent: P2-T05-F1)
- **Bug ID:** BUG-022
- **Priority:** P1 — High
- **Branch / HEAD:** `feat/nexorium-platform-v1` @ `5623f4087a1ccd3fb2e5148e24cb954eb1c387a2`
- **Verdict:** **`B. LOCALLY VERIFIED — EXTERNAL MUX VERIFICATION PENDING`**
- **Production Readiness:** NOT READY / Production deployment NOT AUTHORIZED

## 1. Environment & Dependency Verification

- `hls.js@1.7.5` installed (`npm ls hls.js` → `hls.js@1.7.5`; `require.resolve('hls.js')` → `node_modules/hls.js/dist/hls.js`).
- Verified multi-variant synthetic FFmpeg fixture under `tests/fixtures/video/generated/` (gitignored):
  - `master.m3u8` (normalized to forward slashes: `v360p/index.m3u8`, `v720p/index.m3u8`)
  - `v360p/index.m3u8` + `seg_000.ts..seg_005.ts` (640×360 H.264/AAC, 24s)
  - `v720p/index.m3u8` + `seg_000.ts..seg_005.ts` (1280×720 H.264/AAC, 24s)
  - `captions-en.vtt` & `captions-hi.vtt` (fixed UTF-8 Devanagari encoding after visual screenshot audit caught PS5 mojibake)

## 2. Files Modified & Created

- **Modified:**
  - `tests/fixtures/video/generate-hls-fixture.ps1` — Normalizes relative playlist URIs to `/` and dynamically verifies every variant playlist referenced in `master.m3u8`.
  - `src/modules/enrollments/components/LessonVideoPlayer.tsx` — Integrated real `hls.js@1.7.5` via dynamic client-side `import("hls.js")` (`enableWorker: true`, `startLevel: -1`), dynamic quality selector (`Auto (720p)`, `360p`, `720p` populated strictly from `data.levels`), `LEVEL_SWITCHED` indicator, bounded fatal-error recovery (`max 2` retries), Replay button on `ended`, clean `hls.destroy()` teardown, native Safari/iOS HLS fallback, and preserved BUG-016 protected playback + P2-T05-F1 durable 15s cross-device resume (`GET`/`PUT .../progress`).
  - `tsconfig.json` & `eslint.config.mjs` — Excluded binary MPEG-TS segments `tests/fixtures/video/generated/**` from TS/ESLint parsing.
  - `docs/remediation/ISSUE_TRACKER.md` — Updated `BUG-022` / `P2-T05-F1-C2` to locally verified (external Mux staging pending), added `DEP-AUDIT-1` (6 npm vulnerabilities reported by owner), kept `BUG-032` open.
- **Created:**
  - `tests/e2e/adaptive-hls-player.spec.ts` — 2 real multi-variant HLS Playwright E2E tests (`360px`, `1440px`).
  - `docs/remediation/phase-2/evidence/P2-T05-F1-C2/hls-360-captions-hi.png` & `hls-1440-captions-hi.png`.
  - `docs/remediation/phase-2/P2-T05-F1-C2-hls-integration.md` & `docs/remediation/phase-2/P2-T05-F1-C2-test-evidence.csv`.

## 3. Real Multi-Variant HLS Playback Verification

Verified in headless Chromium (`tests/e2e/adaptive-hls-player.spec.ts`) serving actual `master.m3u8`, `v360p/index.m3u8`, `v720p/index.m3u8`, `seg_*.ts`, `captions-en.vtt`, and `captions-hi.vtt` with proper MIME types:
1. Master playlist, variant playlist, and MPEG-TS segment requests all succeeded.
2. Real media metadata decoded: valid `videoWidth > 0`, `videoHeight > 0`, actual duration ≈ `24s` (`0:00 / 0:24`).
3. Quality selector populated dynamically with `Auto`, `360p`, `720p`; manual switching to `720p` → `360p` → `Auto` succeeded.
4. Actual playback time advanced (`currentTime > 0.3s`), seeking forward to `12s` succeeded, and pause stopped playback cleanly.
5. Real English (`en`) and Hindi (`hi`) WebVTT `<track>` elements switched `mode` to `"showing"` and rendered crisp Devanagari captions inside the screenshot (visually inspected after UTF-8 fix).
6. Zero horizontal overflow at `360px` and `1440px`.

## 4. Quality Gates

| Check | Result | Exit Code |
| :--- | :--- | :--- |
| `npm run typecheck` | Passed | `0` |
| `npm run lint` | Passed (0 errors, 0 warnings) | `0` |
| `npm test` (DB env unset) | `39 passed \| 6 skipped (45)` files; `221 passed \| 47 skipped (268)` tests | `0` |
| Clean `npm run build` | Passed; `62/62` static pages generated | `0` |
| `npm run test:e2e` | `48 passed (1.0m)`, natural exit, `LISTENING_3000=0` | `0` |
| Disposable PostgreSQL 16 DB suite | Preserved at `47/47` from P2-T05-F1 (no DB/migration changes in C2; not double-counted) | N/A |

**Total unique passing tests:** **`316`** (`221` regular + `47` real PG DB baseline + `48` Playwright E2E; `+2` new real HLS E2E tests over `314`).

## 5. Remaining External & Tracked Items

- Live Mux-hosted signed HLS playback, captions, thumbnails/storyboards, and token-expiry verification on staging (`EXT-MUX-1`, `EXT-MUX-2`).
- Dependency health follow-up (`DEP-AUDIT-1`): 6 npm audit findings (2 moderate, 2 high, 2 critical) reported by owner — not touched via `--force` and tracked separately.
- `BUG-032` notification event wiring & durable retry queue remain open.
