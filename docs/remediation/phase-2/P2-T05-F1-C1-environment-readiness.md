# P2-T05-F1-C1 — Environment Diagnostics, Dependency Readiness & HLS Fixture Script (BUG-022)

- **Phase:** 2 — High Priority Bug Resolution
- **Task ID:** P2-T05-F1-C1 (Parent: P2-T05-F1)
- **Bug ID:** BUG-022
- **Branch / HEAD:** `feat/nexorium-platform-v1` @ `5623f4087a1ccd3fb2e5148e24cb954eb1c387a2`
- **Verdict:** **`E. BLOCKED — USER-SIDE INSTALLATION REQUIRED`** (sandbox has no outbound DNS/network access; `hls.js@1.6.15` tarball exists in local npm cache but metadata cache returned `ENOTCACHED` offline; `winget` cannot execute inside sandbox)

## 1. Environment Identification

| Item | Value |
| :--- | :--- |
| Operating System | `Microsoft Windows NT 10.0.26300.0` |
| Shell | Windows PowerShell 5.1 (restricted coding-agent sandbox) |
| Repository Root | `C:\Users\karti\OneDrive\Documents\Nexorium_Ed_Tech` |
| Node.js | `v24.12.0` (`C:\Program Files\nodejs\node.exe`) |
| npm | `11.6.2` (`C:\Program Files\nodejs\npm.ps1`) |
| npm Registry | `https://registry.npmjs.org/` |
| npm Cache | `C:\Users\karti\AppData\Local\npm-cache` |

## 2. Diagnostic Results

- **DNS (`Resolve-DnsName registry.npmjs.org`):** `Name resolution of registry.npmjs.org failed`
- **TCP 443 (`Test-NetConnection registry.npmjs.org -Port 443`):** `False`
- **Confirmed Root Cause:** Outbound DNS and network access are restricted by the coding-agent sandbox (does **not** indicate the user's host machine lacks internet).
- **Existing Dependencies (`npm ls hls.js --all`, `npm ls @mux/mux-player-react --all`):** Both `(empty)`.
- **npm Cache (`npm cache ls hls.js`):** Found:
  - `make-fetch-happen:request-cache:https://registry.npmjs.org/hls.js`
  - `make-fetch-happen:request-cache:https://registry.npmjs.org/hls.js/-/hls.js-1.6.15.tgz`
- **Offline Install (`npm install hls.js@1.6.15 --offline`):** Failed with `ENOTCACHED` (cached packument header not accepted for `only-if-cached` mode).
- **FFmpeg / FFprobe (`where.exe ffmpeg`, `where.exe ffprobe`):** Not installed / not on `PATH`.
- **winget:** Present at `C:\Users\karti\AppData\Local\Microsoft\WindowsApps\winget.exe`, but execution failed inside sandbox (`The file cannot be accessed by the system`).

## 3. Ready-to-Use Tooling Created

- **Reusable Fixture Generator:** `tests/fixtures/video/generate-hls-fixture.ps1` — generates a deterministic 24s multi-variant synthetic H.264/AAC HLS fixture (`360p` + `720p`, aligned 2s GOPs, 4s segments, `master.m3u8`) plus synthetic English & Hindi WebVTT subtitle tracks into `tests/fixtures/video/generated/` (no copyrighted/production media).
- **Narrow `.gitignore` update:** Added `/tests/fixtures/video/generated` so generated media segments are never committed.

## 4. Exact Commands for User's Normal Windows PowerShell Terminal

Run these three steps from `C:\Users\karti\OneDrive\Documents\Nexorium_Ed_Tech` in a normal (non-sandboxed) PowerShell terminal:

```powershell
# 1. Install maintained adaptive HLS library
npm install hls.js

# 2. Install FFmpeg (user-scoped) and open a fresh terminal so PATH refreshes
winget install --id Gyan.FFmpeg -e --scope user

# 3. Generate the synthetic multi-variant HLS fixture (360p + 720p + EN/HI WebVTT)
powershell -ExecutionPolicy Bypass -File tests\fixtures\video\generate-hls-fixture.ps1
```

Once those succeed, re-run the agent for actual `hls.js` player wiring (dynamic import, `Hls.isSupported()`, real manifest quality switching `Auto` + actual levels) and real Playwright multi-variant HLS playback verification.

## 5. Regression Note

No `package.json`, `package-lock.json`, database migration, or application source files were modified in this environment-diagnostics task. The previous verified baseline (`221` regular + `47` real PG DB + `46` Playwright E2E = **`314` unique passing tests**) remains intact.
