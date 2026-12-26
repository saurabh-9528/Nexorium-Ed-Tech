# P2-T05-F1-C3 — Final Adaptive HLS Verification & Local Closure Audit (BUG-022)

- **Phase:** 2 — High Priority Bug Resolution
- **Task ID:** P2-T05-F1-C3 (Parent: P2-T05-F1 / P2-T05)
- **Bug ID:** BUG-022
- **Priority:** P1 — High
- **Branch / HEAD:** `feat/nexorium-platform-v1` @ `5623f4087a1ccd3fb2e5148e24cb954eb1c387a2`
- **Verdict:** **`B. LOCALLY COMPLETE WITH EXPLICIT EXTERNAL PROVIDER VERIFICATION PENDING`**
- **Production Readiness:** NOT READY / Production deployment NOT AUTHORIZED

## 1. Fixes Applied in C3

1. **Permanent Hindi UTF-8 Reproducibility (`tests/fixtures/video/generate-hls-fixture.ps1`):** Replaced raw Devanagari literals with pure ASCII `\uXXXX` escapes decoded via `[System.Text.RegularExpressions.Regex]::Unescape(...)` and written with `[System.Text.UTF8Encoding]::new($false)` (UTF-8 no-BOM), permanently eliminating Windows PowerShell 5.1 mojibake regardless of host locale.
2. **Cross-Session Resume E2E (`tests/e2e/adaptive-hls-resume.spec.ts`):** Added a real two-browser-context Playwright test: Session A plays the real multi-variant HLS fixture, seeks to `12s`, pauses (triggers `PUT .../progress`), and closes; brand-new Session B (zero shared `sessionStorage`) opens the lesson and displays **`Resume Video (0:12)`** (visually inspected in `docs/remediation/phase-2/evidence/P2-T05-F1-C3/resume-session-b-1440.png`).

## 2. Fresh Full Quality Gates (No Historical Substitution)

| Check | Result | Duration | Exit Code |
| :--- | :--- | :--- | :--- |
| `npm run typecheck` | Passed | — | `0` |
| `npm run lint` | Passed (0 errors, 0 warnings) | — | `0` |
| `npm test` (DB env unset) | `39 passed \| 6 skipped (45)` files; `221 passed \| 47 skipped (268)` tests | `11.99s` | `0` |
| Clean `npm run build` | Passed; `62/62` static pages generated | — | `0` |
| `npm run test:e2e` | `49 passed`, natural exit, `LISTENING_3000=0` | `1.7m` | `0` |
| Disposable PostgreSQL 16 DB regression (all 11 migrations) | `6 passed (6)` files; `47 passed (47)` tests (`40` payment + `5` assessment + `1` course + `1` `lesson_progress`), cluster stopped & deleted | `59.91s` | `0` |

**Total unique passing tests executed in this task:** **`317`** (`221` regular + `47` real PG16 DB + `49` Playwright E2E; `+1` new cross-session resume E2E test over `316`). Skipped DB tests in `npm test` are not double-counted.

## 3. Previous Evidence Matrix Audit (`TC-001`..`TC-060`)

- **Pass by execution:** `41` (`TC-001`, `TC-003`..`TC-008`, `TC-010`..`TC-017`, `TC-019`, `TC-021`, `TC-024`..`TC-029`, `TC-031`..`TC-032`, `TC-034`..`TC-035`, `TC-037`..`TC-043`, `TC-047`..`TC-049`, `TC-055`..`TC-060`) — with `TC-034` / `TC-035` now upgraded with two-browser-context Playwright evidence (`adaptive-hls-resume.spec.ts`).
- **Source inspection only:** `19` (`TC-002`, `TC-009`, `TC-018`, `TC-020`, `TC-022`, `TC-023`, `TC-030`, `TC-033`, `TC-036`, `TC-044`..`TC-046`, `TC-050`..`TC-054`).
- **Failed / Blocked:** `0`.

## 4. Remaining External & Tracked Items

- Live Mux-hosted signed HLS playback, captions, thumbnails/storyboards, and token-expiry verification on staging (`EXT-MUX-1`, `EXT-MUX-2`).
- `BUG-032` notification event wiring & durable retry queue (open).
- `DEP-AUDIT-1` — 6 npm audit findings (2 moderate, 2 high, 2 critical) reported by owner (open; no `--force` executed).
- All Phase 1 external staging gates (`P1-T01-CI`, `EXT-RZP-1/2`, `EXT-DB-1/2`, `EXT-PROD-1`, `BUG-007-GAP-1..3`) and Phase 2 staging verification items remain open.
