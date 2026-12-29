# Phase 01 - Fresh Workspace Verification

- **Disposable workspace:** `<artifact-scratch>/phase01-fresh-ws` (removed after verification)
- **Excluded:** `node_modules`, `.next`, `.git`, `coverage`, `playwright-report`, `test-results`, `.env*`
- **Installation:** `npm ci --offline` (online registry blocked by offline sandbox; local npm cache complete)
  - Output: `added 418 packages, and audited 425 packages in 60s`, **0 vulnerabilities**
  - Unrelated npm notice: `npm warn deprecated eslint@9.39.5`
- **HLS Lifecycle (verified explicitly after deleting `tests/fixtures/video/generated`):**
  1. Confirmed absent: `ABSENT=True`
  2. `npm run fixtures:hls:prepare`: generated & validated in `4453ms` (640x360 + 1280x720, h264/aac, 24s, 6 segments each)
  3. `npm run fixtures:hls:verify`: valid (24fps, 48000Hz, EN/HI VTT 3 cues each)
  4. `npm run fixtures:hls:prepare` (2nd call): reused valid fixtures in `299ms`
  5. Corrupted `master.m3u8` -> `fixtures:hls:verify` exited `1` -> `fixtures:hls:prepare` repaired in `2895ms` -> `fixtures:hls:verify` exited `0`
- **Static & Test Checks in Fresh Workspace:**
  - `npm run typecheck`: **Exit 0**
  - `npm run lint`: **Exit 0**
  - `npm test`: **63 passed | 10 skipped (73 files), 396 passed | 74 skipped (470 tests)** in `15.01s`, **0 warnings**
