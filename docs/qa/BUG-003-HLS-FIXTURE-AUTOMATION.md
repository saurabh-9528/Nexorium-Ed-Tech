# BUG-003 - Missing HLS Video Test Fixtures on Fresh Checkout

**QA verification date:** 2026-12-27
**Repository branch:** `feat/nexorium-platform-v1`
**Baseline commit:** `5762f86aa436abfc0f74dcd3eb55e84896ca49d2`
**Scope:** Test fixture tooling, Playwright E2E integration, CI E2E job, test-only encoding corrections, regression coverage, and documentation. No production video playback code was changed.

## 1. Executive Summary

BUG-003 is fixed and verified. A fresh checkout did not contain the gitignored synthetic HLS fixture directory `tests/fixtures/video/generated/`, and nothing in the E2E workflow generated or prepared it. Consequently, all five real adaptive-HLS Playwright tests failed on a fresh baseline with missing-fixture timeouts. The legacy PowerShell generator was not called automatically, passed even when FFprobe was unavailable, deleted existing output before generating, created unused `v0`/`v1` directories, and left no transactional recovery path.

The fix introduces an authoritative, cross-platform Node.js fixture library (`scripts/lib/hls-fixture.mjs`) with CLI commands for generate, verify, and prepare; converts the PowerShell script into a thin compatibility wrapper; adds mandatory FFprobe media validation and atomic staging/validation/replacement; automatically prepares fixtures once per Playwright run in global setup; integrates FFmpeg/FFprobe installation, encoder checks, prepare, and verify into the CI E2E job; fixes confirmed UTF-8 mojibake in HLS/video test strings; and adds 24 tool-independent Vitest regression tests.

Final verification on Windows: the real fixture generator produced a valid 24-second, 24 FPS, H.264/AAC, 48 kHz, 360p + 720p fixture with English and Hindi WebVTT captions (17 files, 7,929,056 bytes); `fixtures:hls:prepare` reused valid fixtures without re-encoding; the five HLS tests passed three consecutive runs (5/5 each); the full Playwright suite passed 57/57; all 348 unit tests passed (74 DB-gated skipped); typecheck, lint, and build passed; and a clean disposable fresh-checkout workspace completed `npm ci` → prepare → verify → build → HLS E2E → delete generated fixtures → normal E2E successfully.

## 2. Bug Description

BUG-003 ("Missing HLS Video Test Fixtures on Fresh Checkout") covered the following defects:

1. `tests/fixtures/video/generated/` is intentionally gitignored (generated media must never be committed), but no automatic step created it before E2E execution. A fresh checkout therefore had no `master.m3u8`, variant playlists, media segments, or captions.
2. The four adaptive-HLS Playwright specs (`adaptive-hls-player.spec.ts`, `adaptive-hls-lifecycle.spec.ts`, `adaptive-hls-renewal.spec.ts`, `adaptive-hls-resume.spec.ts`) route `/__hls/*` requests only to files inside `tests/fixtures/video/generated/`. With that directory absent, all HTTP requests returned 404 and HLS playback never initialized, failing five tests across the four specs.
3. The only generator, `tests/fixtures/video/generate-hls-fixture.ps1`, was Windows PowerShell-only and manual. It was not invoked by `npm run test:e2e` or CI.
4. The PowerShell generator had reliability defects: it treated FFprobe as optional (`if (Get-Command ffprobe ...)`), exited 0 even when FFprobe was missing; it deleted an existing output directory before running FFmpeg (so a failed regeneration destroyed previous fixtures); it pre-created `v0`/`v1` directories while FFmpeg's `name:360p`/`name:720p` mapping wrote `v360p`/`v720p`, leaving empty residual directories; and it performed no structural, caption, or media validation.
5. The GitHub Actions E2E job had no FFmpeg/FFprobe installation or verification, no encoder verification, and no prepare/verify steps before the build and E2E run.
6. Confirmed test-only UTF-8 mojibake existed in HLS/video Playwright test strings (Hindi caption label `à¤¹à¤¿à¤¨à¥à¤¦à¥€` instead of `हिन्दी`, and em-dash `â€”` instead of `—`). The previously generated local `captions-en.vtt` also began with a UTF-8 BOM despite the generator intending UTF-8 no-BOM output.

## 3. Severity and Priority

- **Severity:** High for CI/E2E test reliability. Every fresh checkout or CI run would fail the real adaptive-HLS verification suite because required test fixtures are absent by design.
- **Priority:** P1 for test infrastructure automation. The application's production HLS player was not proven defective; the failures were caused by missing local test assets and tooling gaps.
- **User impact:** None directly in production playback. Indirectly, the broken E2E gate prevented reliable regression protection for adaptive HLS quality switching, caption switching, resume, renewal, and lifecycle behavior.

## 4. Scope and Constraints

In scope:

- One authoritative Node.js `.mjs` generator/validator/preparer using `node:child_process` with argument arrays and `shell: false` (no shell string concatenation), supporting Windows, Linux, and macOS, paths with spaces/Unicode, Windows drive letters, and path separators.
- Compatibility wrapper for `tests/fixtures/video/generate-hls-fixture.ps1` preserving `-OutputDir` and `-DurationSeconds`.
- Preserved media contract: 24 seconds, 24 FPS, H.264 video, AAC audio, 48,000 Hz, 360p (640x360) and 720p (1280x720) variants, aligned keyframes/segment boundaries (`-g 48 -keyint_min 48 -sc_threshold 0`, `independent_segments`), 4-second VOD segments, master playlist, English + Hindi WebVTT captions, synthetic `testsrc2`/`sine` FFmpeg sources, local-only generation.
- npm commands: `fixtures:hls:generate`, `fixtures:hls:verify`, `fixtures:hls:prepare`, and `test:e2e:hls`.
- Mandatory FFprobe validation, actionable non-zero failures, installation guidance, transactional staging/replacement, failure preservation, concurrency locking, and cleanup of only generator-owned artifacts.
- One-time automatic preparation per relevant Playwright run in global setup, preserving existing config/setup/teardown/server/timeout behavior and avoiding FFmpeg for unrelated non-HLS browser subsets where practical.
- CI E2E job updates in the required order while preserving existing triggers, permissions, concurrency, env, other jobs, build checks, and failure artifacts.
- Git-ignored generated/staging artifacts; confirmed test-only encoding corrections; regression tests; documentation.

Explicitly out of scope / not performed:

- No BUG-004 work, no commit, push, deploy, PR creation, production Supabase/DB connection, real env-file modification, payment/auth behavior change, or production video streaming behavior change.
- No skipping, deleting, weakening, or timeout-increasing of existing HLS tests; no fake playback replacing real HLS; no generated media committed; no new dependencies.
- Existing unrelated working-tree changes (including approved BUG-001 and BUG-002 work) were preserved.

## 5. Root Cause Analysis

Confirmed causal chain:

1. `.gitignore` excludes `/tests/fixtures/video/generated`, so a fresh checkout intentionally has no HLS media fixture.
2. `package.json` provided only `"test:e2e": "playwright test"`; Playwright global setup started the Next.js server and checked health but did not generate or validate fixtures.
3. The four adaptive-HLS specs intercept `/__hls/` and read files from `tests/fixtures/video/generated/`; a missing directory yields 404 responses for `master.m3u8`, variant playlists, `.ts` segments, and `.vtt` captions. hls.js never exposes manifest levels, so `video-quality-select` never appears and playback waits time out.
4. Baseline reproduction in a disposable copy without generated fixtures confirmed all five HLS tests fail (see Section 6).
5. Copying valid fixtures into the same disposable copy made all five tests pass, isolating the cause to missing/corrupt fixture assets rather than application playback logic.
6. CI (`e2e` job) had checkout, Node 22, `npm ci`, Playwright Chromium install, build, and E2E, but no FFmpeg/FFprobe installation or verification and no HLS fixture prepare/verify steps. A CI runner using the `ubuntu-latest` image cannot be assumed to provide the required binaries/encoders.
7. Even after fixtures are generated, the old PowerShell generator silently accepted missing FFprobe, lacked validation, and was destructive on failure. New automation therefore needed an authoritative validator and transactional preparation rather than merely invoking the legacy script.

## 6. Baseline Evidence

Baseline reproduction was performed in a disposable workspace (`C:\Users\karti\AppData\Local\Temp\opencode\bug003-repro-baseline`) copied from the working tree without `tests/fixtures/video/generated`, using the existing build outputs for server startup only. CI retries were unset.

### Baseline missing-fixture result (all HLS specs)

| Spec / case | Baseline result | Failure evidence |
|---|---|---|
| `adaptive-hls-lifecycle.spec.ts` lifecycle test | Failed | `video-quality-select` not visible within 10,000 ms (line 128 at baseline) |
| `adaptive-hls-player.spec.ts` at 360px | Failed | `video-quality-select` not visible within 10,000 ms (line 122) |
| `adaptive-hls-player.spec.ts` at 1440px | Failed | `video-quality-select` not visible within 10,000 ms (line 122) |
| `adaptive-hls-renewal.spec.ts` renewal test | Failed | 30,000 ms test timeout at `waitForFunction` (line 118) |
| `adaptive-hls-resume.spec.ts` cross-session resume | Failed | 30,000 ms timeout at `pageA.waitForFunction` (line 139) |
| **Total** | **5 failed / 5** | Exit code 1; log `bug003-evidence-baseline-missing-all.log` |

### Baseline targeted mutation and tool-availability reproduction

| Scenario | Baseline Playwright/tool result | Observation |
|---|---|---|
| Valid fixture directory copied in | 5 passed | Confirms tests pass when valid fixtures are present |
| Missing `master.m3u8` | Adaptive player 2 failed | `video-quality-select` not found (10 s) |
| Missing `v720p/index.m3u8` | Adaptive player 2 passed | Baseline test only required some variant to load; validator now rejects |
| Missing `v360p/seg_000.ts` | Adaptive player 2 passed | Playback chose another available path; validator now rejects broken reference |
| Missing `v720p/seg_000.ts` | Player + lifecycle 3 passed | Baseline tests did not exercise that segment; validator now rejects |
| Missing both variants' `seg_000.ts` | Adaptive player 2 failed | `waitForFunction` 30 s timeout |
| Missing `captions-hi.vtt` | Adaptive player 2 passed (pre-fix) | Pre-fix spec only checked textTrack mode; post-fix spec asserts Hindi option label and Devanagari cue load |
| Corrupted `master.m3u8` | Adaptive player 2 failed | `video-quality-select` not found (10 s) |
| Legacy PS generator without FFmpeg on PATH | Exit 1 | Printed `winget install --id Gyan.FFmpeg -e --scope user` |
| Legacy PS generator without FFprobe on PATH (FFmpeg available) | **Exit 0, fixture generated** | Confirms FFprobe was not mandatory; new validator/generator fails with guidance |

### Baseline local generated fixture audit (pre-fix)

The pre-fix local `tests/fixtures/video/generated/` contained 17 files (7,936,204 bytes), `master.m3u8` referencing `v360p/index.m3u8` and `v720p/index.m3u8`, six 4-second segments per variant, valid Devanagari UTF-8 in `captions-hi.vtt`, residual empty `v0`/`v1` directories from the legacy script, and a UTF-8 BOM at the start of `captions-en.vtt`.

## 7. Affected Files

### New files

| File | Purpose |
|---|---|
| `scripts/lib/hls-fixture.mjs` | Shared library: tool execution with argument arrays, FFmpeg arg builder, caption writer, playlist normalization/validation, FFprobe metadata inspection, locking, transactional generation/prepare, CLI parsing and error formatting |
| `scripts/generate-hls-fixture.mjs` | `fixtures:hls:generate` CLI |
| `scripts/verify-hls-fixture.mjs` | `fixtures:hls:verify` CLI |
| `scripts/prepare-hls-fixture.mjs` | `fixtures:hls:prepare` CLI |
| `tests/fixtures/video/hls-fixture.test.ts` | 24 Vitest regression tests covering validation, recovery, safety, concurrency, CLI behavior, and Playwright preparation selection |
| `docs/qa/BUG-003-HLS-FIXTURE-AUTOMATION.md` | This QA report |

### Modified files

| File | Change |
|---|---|
| `tests/fixtures/video/generate-hls-fixture.ps1` | Reduced to a thin PowerShell wrapper invoking `scripts/generate-hls-fixture.mjs`; preserves `-OutputDir` (default `generated`) and `-DurationSeconds` (default 24) |
| `package.json` | Added `fixtures:hls:generate`, `fixtures:hls:verify`, `fixtures:hls:prepare`, and `test:e2e:hls`; preserved existing scripts |
| `.gitignore` | Added ignore rules for `.generated.staging-*` and `.generated.backup-*` alongside existing `/tests/fixtures/video/generated` |
| `tests/e2e/global-setup.ts` | Added conditional one-time HLS fixture preparation before server health/start; preserved existing server lifecycle and PID handling |
| `.github/workflows/ci.yml` | Added FFmpeg/FFprobe install-or-verify, encoder verification, fixture prepare, and fixture verify steps to E2E job in required order |
| `tests/e2e/adaptive-hls-player.spec.ts` | Fixed Hindi label and em-dash mojibake; added caption option and English/Hindi cue-load assertions without weakening existing checks |
| `tests/e2e/adaptive-hls-resume.spec.ts` | Fixed Hindi caption label mojibake |
| `tests/e2e/video-learning-player.spec.ts` | Fixed test-only banner em-dash mojibake |
| `tests/e2e/protected-video.spec.ts` | Fixed test-only banner em-dash mojibake |
| `README.md` | Added FFmpeg/FFprobe prerequisites, fixture commands, auto-preparation behavior, and compatibility wrapper notes |

No production files were modified for BUG-003. Approved BUG-001/BUG-002 files and unrelated pre-existing working-tree changes were left intact.

## 8. Implementation Details: Authoritative Generator and CLI Tooling

### Shared library (`scripts/lib/hls-fixture.mjs`)

- **Safe process execution:** `runTool()` uses `spawn(command, args, { shell: false, windowsHide: true, ... })` with an argument array only. Paths with spaces, Unicode names, Windows drive letters, and separators are never interpolated into a shell command string. Timeouts, `ENOENT` errors, non-zero exits, and stderr tails are captured for actionable messages.
- **Default output:** `tests/fixtures/video/generated` relative to the repository root.
- **Unsafe target guard:** refuses root, home, project root, and fixture-parent directories as output targets to prevent accidental recursive deletion outside a dedicated generated fixture directory.
- **FFmpeg contract (preserved from legacy script):**
  - `testsrc2=size=1280x720:rate=24:duration=<duration>` synthetic video and `sine=frequency=440:sample_rate=48000:duration=<duration>` synthetic audio.
  - Filtergraph splits to 640x360 (`v:0`, `libx264`, `veryfast`, 600k/700k/1200k) and 1280x720 (`v:1`, `libx264`, `veryfast`, 1800k/2100k/3600k).
  - `-g 48 -keyint_min 48 -sc_threshold 0` for aligned 2-second GOPs at 24 FPS; `aac` 64k mono; HLS `-hls_time 4`, VOD playlist type, `independent_segments`, master `master.m3u8`, `-var_stream_map "v:0,a:0,name:360p v:1,a:1,name:720p"`.
  - Segment template `v%v/seg_%03d.ts`, playlist `v%v/index.m3u8`, with staging pre-creating `v360p` and `v720p` so no unused `v0`/`v1` directories remain.
- **Playlist normalization:** after FFmpeg succeeds, non-comment URI lines in `master.m3u8` and variant playlists have backslashes converted to `/`, line endings normalized to LF, BOM stripped, and a single trailing newline enforced.
- **Captions:** deterministic English and Hindi WebVTT generated in Node with UTF-8 no BOM and LF endings; cue boundaries scale with duration (`0 → 8 → 16 → 24s` for the default 24s fixture). Hindi text is stored as real UTF-8 Devanagari in source and written directly as UTF-8.
- **Tool checks:** generation verifies both `ffmpeg` and `ffprobe` availability (`-version`) before encoding and prints OS-specific installation guidance on failure (`winget`, `apt-get`, `brew`; optional `HLS_FFMPEG_PATH` / `HLS_FFPROBE_PATH` overrides).
- **Error taxonomy:** distinct codes `HLS_FFMPEG_UNAVAILABLE`, `HLS_FFPROBE_UNAVAILABLE`, `HLS_FIXTURE_INVALID`, `HLS_FIXTURE_GENERATION_FAILED`, `HLS_FIXTURE_LOCK_TIMEOUT`, `HLS_FIXTURE_INVALID_ARGUMENT`, `HLS_FIXTURE_UNSAFE_TARGET`.

### CLI commands

- `npm run fixtures:hls:generate` (`scripts/generate-hls-fixture.mjs`): generates into staging, normalizes, writes captions, validates with FFprobe, then publishes atomically; supports `--output-dir`, `--duration-seconds`, `--ffmpeg`, `--ffprobe`, `--lock-timeout-ms`, `--help`.
- `npm run fixtures:hls:verify` (`scripts/verify-hls-fixture.mjs`): validates existing fixture and FFprobe metadata, prints a concise summary (`variant codec/fps/sample rate/duration/segment count` and caption cues), exits non-zero with enumerated errors and `npm run fixtures:hls:prepare` guidance on failure.
- `npm run fixtures:hls:prepare` (`scripts/prepare-hls-fixture.mjs`): acquires lock, validates existing fixture and returns `reused` without invoking FFmpeg when valid; otherwise generates into staging, validates before replacement, and returns `generated`.
- PowerShell compatibility wrapper: `tests/fixtures/video/generate-hls-fixture.ps1` resolves the repository root, invokes `node scripts/generate-hls-fixture.mjs --output-dir $OutputDir --duration-seconds $DurationSeconds`, and throws on non-zero exit. Verified with a path containing spaces and Unicode (`HLS fixtures üñî`) with `-DurationSeconds 4`.

## 9. Validator Checks (20 Required Checks)

`validateHlsFixture()` performs the following 20 checks, collecting all applicable violations and failing with a non-zero exit code and actionable error list:

1. Generated fixture directory exists and is a directory.
2. `master.m3u8` exists, is a regular file, and is readable.
3. Playlists are strict UTF-8 (fatal decoder; rejects U+FFFD replacement characters) and begin with `#EXTM3U`.
4. Every `#EXT-X-STREAM-INF` entry has a valid `RESOLUTION=WxH` and positive numeric `BANDWIDTH`, with no duplicate resolutions.
5. The master playlist declares both required variants: 640x360 (`640x360`) and 1280x720 (`1280x720`).
6. Playlist URIs are relative, use forward-slash URL separators, are not absolute/external (`scheme:`), and resolve inside the fixture directory (no traversal escape).
7. Master variant references resolve to existing variant playlist files (broken-reference detection).
8. Each variant playlist declares required HLS tags: `#EXT-X-VERSION`, `#EXT-X-TARGETDURATION`, `#EXT-X-MEDIA-SEQUENCE`, `#EXT-X-PLAYLIST-TYPE:VOD`, `#EXT-X-INDEPENDENT-SEGMENTS`, and `#EXT-X-ENDLIST`.
9. Variant `#EXT-X-TARGETDURATION` is present and equals 4 seconds.
10. Every `#EXTINF` segment duration is valid and approximately 4 seconds (tolerance ±0.5 s), every media URI has a preceding `#EXTINF`, and no orphan `#EXTINF` remains at end of playlist.
11. Variant segment count matches the expected duration/segment length (6 segments for the default 24 s fixture) and total playlist duration is within ±1.5 s of expected duration.
12. Every media segment is an `.ts` MPEG-TS reference, unique within its playlist (duplicate reference rejected).
13. Every referenced media segment exists as a regular file and is non-empty (broken reference and empty-segment detection).
14. Both caption files exist and are readable: `captions-en.vtt` (English) and `captions-hi.vtt` (Hindi).
15. Each caption file begins with the required `WEBVTT` header.
16. Every WebVTT cue timestamp line (`HH:MM:SS.mmm --> HH:MM:SS.mmm`) is valid, ends after it starts, cues do not overlap or go backward, cues end within media duration tolerance, caption text is non-empty, and captions cover to approximately the expected duration.
17. Caption encoding/content checks: strict UTF-8 without U+FFFD; English captions contain Latin text; Hindi captions contain Devanagari (`U+0900–U+097F`); common mojibake byte patterns (`Ã.`, `Â.`, `â€`, `à¤`, `à¥`) are rejected.
18. FFprobe executable is mandatory for validation (`-version` check) with actionable install guidance when unavailable or failing.
19. FFprobe (`-v error -print_format json -show_format -show_streams`, argument array) is run against both variant playlists and must report for each: video codec `h264`, audio codec `aac`, audio sample rate 48000 Hz, mono (1 channel), frame rate 24 FPS (from `avg_frame_rate`/`r_frame_rate`), and resolution matching `640x360` or `1280x720`.
20. FFprobe format duration is present and within ±1.5 s of the expected duration (24 s default) for both variants; failures produce detailed per-variant error messages.

## 10. Preparation, Recovery, and Transactional Safety

`prepareHlsFixture()` design:

1. **Safe target + lock:** validates the output directory is not a protected path, then acquires a cross-process lock file in the OS temp directory (`nexorium-hls-fixture-<sha256-of-normalized-target>.lock`, lower-cased on Windows). Lock files contain a random token, PID, target, and timestamp. Creation uses exclusive `open(..., "wx")`; waiters poll with bounded timeout (`HLS_FIXTURE_LOCK_TIMEOUT`); stale locks are removed when PID is dead or age exceeds stale threshold; release removes the lock only if its token still matches (never another process's lock).
2. **Reuse:** under lock, validates existing fixtures with FFprobe. If valid, returns `status: "reused"` without calling FFmpeg and cleans orphan generator-owned staging/backup siblings. Valid fixture bytes are unchanged.
3. **Staging generation:** if missing or invalid, creates sibling staging directory `.generated.staging-*` via `mkdtempSync`, creates `v360p`/`v720p` subdirs, verifies FFmpeg/FFprobe, runs FFmpeg, normalizes playlists, writes captions, then validates the **staging** output with full structural + FFprobe validation.
4. **Atomic replacement:** only after staging validation passes, renames existing `generated` to sibling backup `.generated.backup-*` (if present), renames staging to `generated`; if the publish rename fails, restores the backup. On success, removes its backup and any orphan `.generated.staging-*`/`.generated.backup-*` artifacts owned by the generator (verified by directory parent + prefix before recursive removal). Unrelated sibling directories/files are never touched.
5. **Failure preservation:** if tool checks, FFmpeg encoding, normalization, or staging validation fail, the invocation's staging directory is removed; existing fixtures remain untouched and any moved backup is restored; error reports FFmpeg output tail or validation details plus rerun guidance.
6. **Concurrency:** two concurrent `prepare` calls against the same target serialize on the lock: the first generates and validates; the second waits, revalidates the published fixture, and reuses it. Only one FFmpeg generation occurs; no staging or lock leftovers remain.

Confirmed integration behavior (real tools, disposable directory `bug003-integration-safety`):

- Corrupt `master.m3u8` in a copy of the fixture: `prepare` exited 0 and regenerated valid fixtures internally in 2,947 ms; subsequent `verify` exited 0; no sibling leftovers.
- Failed generation with unavailable FFmpeg on an existing valid fixture: exited 1 with `HLS_FFMPEG_UNAVAILABLE` guidance; SHA-256 tree hash before/after identical (fixture preserved); no sibling leftovers.
- Missing fixture directory: `verify` exited 1 with `HLS_FIXTURE_INVALID` and `npm run fixtures:hls:prepare` guidance.

## 11. Concurrency and Cleanup Details

- Lock directory defaults to `os.tmpdir()` (CI/Linux `/tmp`, Windows temp directory); tests inject a disposable `lockDir` so no global state leaks.
- Lock file path hashing normalizes Windows path case and resolves relative segments, so different spellings of the same target share one lock.
- Staging/backup prefixes derive from the target basename; ignored patterns cover `.generated.staging-*` and `.generated.backup-*` under `tests/fixtures/video/`.
- Cleanup validates both `path.dirname(candidate) === parent` and `basename.startsWith(expectedPrefix)` before `rmSync`; only directories matching those prefixes are removed on success/reuse. A regression test verifies unrelated sibling directories survive cleanup.
- Lock release verifies stored token; stale lock takeover handles dead processes or expired ages.

## 12. Playwright E2E Integration

`tests/e2e/global-setup.ts` retains all existing behavior (PID file cleanup, health probe `http://127.0.0.1:3000/api/v1/health`, CI conflict error when server already running, `next start` spawn with placeholder Supabase env, unref/FD handling, 60 s startup deadline, PID file write/cleanup, teardown compatibility). Added before server startup:

- `shouldPrepareHlsFixtures(argv, env)`:
  - Returns `false` when `HLS_FIXTURE_SKIP_PREPARE=1`; returns `true` when `HLS_FIXTURE_FORCE_PREPARE=1`.
  - Parses Playwright CLI positional filters after the `test` command, skipping known value options (`--config`, `--project`, `--grep`, `--reporter`, `--workers`, `--shard`, `--timeout`, `--output`, `--retries`, etc.).
  - No positional args (full E2E), `tests/e2e` directory, any token containing `hls`/`adaptive-hls`, or a path ancestor of one of the four HLS spec files → prepare.
  - Specific unrelated spec paths (for example `tests/e2e/protected-video.spec.ts`, `tests/e2e/video-learning-player.spec.ts`, `tests/e2e/public-and-auth-flows.spec.ts`) → skip preparation, avoiding FFmpeg for unrelated subsets.
- Preparation runs synchronously once in global setup via `spawn(process.execPath, ["scripts/prepare-hls-fixture.mjs"], { shell: false, stdio: "inherit" })`; non-zero exit rejects with exit-code message and prepare guidance. Valid fixtures are reused (~280–400 ms validation) rather than re-encoded.
- `npm run test:e2e:hls` runs the four HLS specs only; `npm run test:e2e` remains `playwright test` (full suite) and auto-prepares once before workers start.
- Verified: full E2E log contained exactly one `[hls-fixtures] Reused valid fixtures ... (282ms)` line; unrelated `protected-video.spec.ts` subset run (5 passed) contained zero `[hls-fixtures]` lines.

## 13. CI Workflow Integration

`.github/workflows/ci.yml` E2E job (`e2e`, `needs: quality-and-build`, `runs-on: ubuntu-latest`) now runs in this order:

1. `actions/checkout@v4`
2. `actions/setup-node@v4` (Node 22, npm cache)
3. `npm ci`
4. **Install or verify FFmpeg and FFprobe:** if either `ffmpeg` or `ffprobe` is not on PATH, `sudo apt-get update` + `sudo apt-get install -y --no-install-recommends ffmpeg`; then `ffmpeg -version` and `ffprobe -version`.
5. **Verify required FFmpeg encoders:** inspects `ffmpeg -hide_banner -encoders` and fails with `::error::` if `libx264` or `aac` is unavailable.
6. `npx playwright install --with-deps chromium`
7. **Prepare synthetic HLS test fixtures:** `npm run fixtures:hls:prepare`
8. **Verify synthetic HLS test fixtures:** `npm run fixtures:hls:verify`
9. `npm run build`
10. `npm run test:e2e -- --workers=2`
11. `actions/upload-artifact@v4` on failure (`playwright-report/`, `test-results/`, 7-day retention)

Preserved unchanged: workflow triggers (`pull_request`, pushes to `main` and `feat/nexorium-platform-v1`), `permissions: contents: read`, concurrency group/cancel-in-progress, E2E job env placeholders (no real credentials), `quality-and-build` job (typecheck/lint/test/build/typecheck), `postgres-integration` job with its three DB test phases, and failure artifact behavior. No deployment, secrets, or production credentials were added. The workflow file is statically verified (no YAML/shell syntax errors; `git diff --check` clean); it was intentionally not pushed/triggered because commit/push/PR is prohibited.

## 14. Encoding and Mojibake Fixes

Confirmed test-only defects fixed:

- `tests/e2e/adaptive-hls-player.spec.ts`: corrected Hindi caption label from mojibake to UTF-8 `हिन्दी`; corrected synthetic banner em-dash to `—`; added assertions that the captions `<select>` has `English`/`हिन्दी` option text and that selecting `en`/`hi` loads real cues (English containing `Nexorium`; Hindi matching Devanagari `[\u0900-\u097F]`). Existing manifest, playback, quality, seek, and screenshot assertions were preserved.
- `tests/e2e/adaptive-hls-resume.spec.ts`: corrected Hindi caption label to `हिन्दी`.
- `tests/e2e/video-learning-player.spec.ts`: corrected test banner em-dash to `—`.
- `tests/e2e/protected-video.spec.ts`: corrected test banner em-dash to `—`.
- Generator output: both `captions-en.vtt` (250 bytes) and `captions-hi.vtt` (497 bytes) now begin with bytes `57 45 42 56 54 54` (`WEBVTT`, no BOM `EF BB BF`), contain LF-only line endings, strict-decode UTF-8, and contain no U+FFFD/mojibake.

Production localization, unrelated production components, and unrelated test files with pre-existing non-ASCII text were untouched to avoid unrelated refactoring.

## 15. Regression Test Coverage

`tests/fixtures/video/hls-fixture.test.ts` contains **24 Vitest tests** using disposable temp directories and injectable mock tool runners, so ordinary unit tests do not require local FFmpeg/FFprobe. Actual FFmpeg integration was verified separately via the CLIs (Section 16).

Coverage mapping to required scenarios:

| # | Scenario | Test coverage |
|---|---|---|
| 1 | Valid fixture passes verification | Complete fixture: playlists, 12 segments, captions, 3 FFprobe calls, variant metadata |
| 2 | Missing fixture directory | Validation fails with missing-directory error |
| 3 | Missing `master.m3u8` | Validation fails with missing-master error |
| 4 | Missing variant playlist referenced by master | Validation reports broken reference `v720p/index.m3u8` |
| 5 | Missing referenced media segment | Validation reports broken reference `seg_002.ts` |
| 6 | Empty referenced media segment | Validation reports empty `seg_003.ts` |
| 7 | Missing caption file | Validation reports missing Hindi WebVTT captions |
| 8 | Corrupted/invalid playlist & invalid WebVTT header/timestamps | Invalid master header test; caption header test; invalid timestamp line test |
| 9 | Broken relative reference in master | Validation reports `v720p/missing.m3u8` does not exist |
| 10 | External/traversal/backslash URI rejection | Rejects `https://cdn.example.com/...`, `../../outside.ts`; backslash normalization/rejection covered by generation/validator tests |
| 11 | Mojibake/invalid UTF-8/Devanagari/English checks | Rejects non-Devanagari Hindi (`?` replacement), U+FFFD, mojibake regex; generated Hindi/English captions strict-decoded |
| 12 | FFprobe metadata mismatches | Rejects VP9, Opus, 320x180, 44100 Hz, 30 FPS, 10 s duration, invalid JSON, non-zero FFprobe exit |
| 13 | FFprobe unavailable | Validation throws actionable guidance containing winget/apt-get/brew |
| 14 | FFmpeg unavailable | Generation throws actionable guidance; no target/staging/lock leftovers |
| 15 | Reuse valid fixture without FFmpeg | `prepare` returns `reused`, zero FFmpeg calls, fixture tree hash unchanged, lock cleaned |
| 16 | Corrupted fixture recovery via staging | `prepare` returns `generated`, one FFmpeg generation, valid master published, no staging/lock leftovers |
| 17 | Failure preservation + partial cleanup | FFmpeg failure with partial staging write preserves fixture tree hash; staging/lock leftovers removed |
| 18 | Spaces/Unicode output paths + URI normalization + UTF-8 Devanagari | `HLS fixtures üñî with spaces` path, Windows backslash FFmpeg URIs normalized to forward slashes, Hindi captions no BOM/valid UTF-8; plus real wrapper integration test |
| 19 | Concurrent preparation serialization | Two simultaneous `prepare` calls yield sorted `["generated","reused"]`, single FFmpeg generation, valid final fixture, no leftovers |
| 20 | Orphan cleanup scope | Orphan `.generated.staging-*`/`.generated.backup-*` removed on reuse; unrelated sibling directory preserved |
| 21 | Safe FFmpeg argument array contract | Array args contain 24s/24 FPS H.264/AAC/48 kHz contract, `600k`/`1800k`/`64k`, var_stream_map; spaces preserved in one arg; no `&&` or quote concatenation |
| 22 | Verify CLI non-zero actionable failure | Spawned CLI returns exit 1, `HLS_FIXTURE_INVALID`, prepare guidance |
| 23 | Playwright preparation selection (full/HLS/explicit) | Full command, `--workers=2`, explicit HLS spec, `tests/e2e` directory all trigger prepare |
| 24 | Playwright skip rules for unrelated subsets and env overrides | Non-HLS spec paths skip; `HLS_FIXTURE_SKIP_PREPARE=1` skips; `HLS_FIXTURE_FORCE_PREPARE=1` forces |

## 16. Media Contract Verification and FFprobe Evidence

Generated fixture after running `npm run fixtures:hls:generate` in the primary workspace:

- **File count/size:** 17 files, 7,929,056 bytes total.
- **Structure:** `master.m3u8`, `v360p/index.m3u8`, `v720p/index.m3u8`, six `.ts` segments per variant (`seg_000.ts`–`seg_005.ts`), `captions-en.vtt`, `captions-hi.vtt`; no residual `v0`/`v1`, staging, or backup directories.
- **Master playlist:** `#EXTM3U`, `#EXT-X-VERSION:6`, two `#EXT-X-STREAM-INF` entries (`RESOLUTION=640x360`, `RESOLUTION=1280x720`) referencing `v360p/index.m3u8` and `v720p/index.m3u8` with forward slashes; 283 bytes, no CRLF.
- **Variant playlists:** 315 bytes each, `#EXT-X-TARGETDURATION:4`, `#EXT-X-PLAYLIST-TYPE:VOD`, `#EXT-X-INDEPENDENT-SEGMENTS`, six `#EXTINF:4.000000,` entries, `#EXT-X-ENDLIST`, no CRLF.
- **Captions:** English 250 bytes, Hindi 497 bytes, both `WEBVTT` first bytes without BOM, LF endings, 3 cues each spanning 0–8/8–16/16–24 s; Hindi contains UTF-8 Devanagari text.

FFprobe evidence (actual local output, FFprobe `9.1-full_build-www.gyan.dev`):

| Variant playlist | Video | Resolution | Frame rate (`r_frame_rate`/`avg_frame_rate`) | Audio | Sample rate | Channels | Format duration |
|---|---|---|---|---|---|---|---|
| `v360p/index.m3u8` | `h264` | `640x360` | `24/1` / `24/1` | `aac` | `48000` Hz | 1 | `24.000000` s |
| `v720p/index.m3u8` | `h264` | `1280x720` | `24/1` / `24/1` | `aac` | `48000` Hz | 1 | `24.000000` s |

`npm run fixtures:hls:verify` output confirmed both variants `h264/aac 24fps 48000Hz 24s (6 segments)` and captions `captions-en.vtt(3 cues), captions-hi.vtt(3 cues)`. Local tooling used: FFmpeg/FFprobe 9.1-full_build-www.gyan.dev with `libx264` and `aac` encoders; Node `v24.12.0`; npm `11.6.2`; OS Windows NT 10.0.26300.0; Playwright `1.65.2`; Vitest `5.1.2`.

Additional integration checks:

- PowerShell wrapper generated a 4-second fixture into a path containing spaces and Unicode (`HLS fixtures üñî`) and `verify --duration-seconds 4` passed (both variants 24 fps/48000 Hz/4 s, 1 segment each).
- Real corrupted-fixture recovery and failed-generation preservation checks passed as recorded in Section 10.
- Real generator with unavailable FFprobe (`--ffprobe __bug003_missing_ffprobe__`) exited 1, printed winget/apt-get/brew guidance, created no fixture directory, and left no staging siblings.
- `git check-ignore -v` confirmed generated and staging/backup patterns are ignored.

## 17. Environment Testing Matrix

| Environment / check | Result | Notes |
|---|---|---|
| Windows 11 (NT 10.0.26300.0), Node 24.12.0, npm 11.6.2 | **Verified** | All commands, real FFmpeg generation/validation, 3× HLS runs, full E2E, fresh-checkout flow |
| Windows PowerShell 5.1 wrapper with spaces/Unicode path | **Verified** | `-OutputDir` / `-DurationSeconds 4` delegated to Node generator; verify passed |
| Ubuntu-latest CI workflow definition | **Prepared / statically verified** | Steps added in required order; not triggered because commit/push/PR is out of scope; YAML reviewed and `git diff --check` clean |
| Linux runtime | Not executed locally | Implementation uses cross-platform Node APIs, argument arrays, `shell:false`, forward-slash playlist normalization, POSIX-compatible paths; CI workflow installs `ffmpeg` via apt if absent |
| macOS runtime | Not executed locally | Same cross-platform Node code and `brew install ffmpeg` guidance present; not executed in this Windows environment |
| Unit tests without FFmpeg dependency | **Verified** | 24 fixture tests use mocks/temp dirs; full `npm test` passes without invoking real FFmpeg |
| Unrelated browser subset (`protected-video.spec.ts`) | **Verified** | 5 passed, zero `[hls-fixtures]` prepare output |
| Full E2E run with auto-preparation | **Verified** | 57 passed; one prepare invocation (`Reused valid fixtures`, 282 ms) |

## 18. Before and After Test Results

| Check | Before (baseline) | After (BUG-003 fix) |
|---|---|---|
| Adaptive HLS Playwright specs | **5 failed / 5** (missing fixtures) | **5 passed / 5** × 3 consecutive runs |
| Full Playwright E2E | Not runnable reliably for HLS on fresh checkout | **57 passed** (51.6 s, `--workers=2`) |
| Unit tests (`npm test`) | Baseline: 324 passed / 0 failed / 74 DB-gated skipped | **348 passed / 0 failed / 74 skipped** (61 test files passed, 10 skipped) |
| Fixture regression suite | None | **24 passed / 24** |
| Typecheck (`npm run typecheck`) | Baseline passing | **Exit 0** |
| Lint (`npm run lint`) | Baseline passing | **Exit 0** |
| Production build (`npm run build`) | Baseline passing | **Exit 0** (17,027 ms primary; 26,427 ms fresh workspace) |
| Fixture verify CLI on generated fixture | No validator existed | **Exit 0**, both variants/captions valid |
| FFprobe mandatory | Legacy script passed with FFprobe absent | **Fails with guidance** when FFprobe unavailable |
| Fresh checkout HLS fixture state | Missing | **Auto-generated/validated** by prepare/global setup |

Baseline full-unit count (324) includes approved BUG-001/BUG-002 tests; the increase to 348 is accounted for by the 24 new BUG-003 fixture tests. Existing HLS tests were not skipped, weakened, deleted, or given increased timeouts; the caption assertions were strengthened.

## 19. Repeatability and Performance Measurements

Measured on the primary Windows workspace (Node 24.12.0, FFmpeg 9.1, warm filesystem):

| Operation | Internal time | Wall time / notes |
|---|---|---|
| `fixtures:hls:generate` (24 s, 360p+720p) | 2,784 ms | 3,867 ms including npm startup; 17 files, 7,929,056 bytes |
| `fixtures:hls:verify` | Not separately timed internally | Exit 0; FFprobe on both variant playlists |
| `fixtures:hls:prepare` (valid fixture reuse) | 317 ms | 1,330 ms including npm startup; zero FFmpeg encoding |
| Real corrupt-fixture recovery via `prepare` | 2,947 ms | Disposable copy; regenerated, validated, replaced, no leftovers |
| HLS E2E run 1/2/3 | — | 15.4 s / 15.3 s / 14.7 s; 5 passed each |
| Full E2E (`--workers=2`) | — | 51.6 s; 57 passed (59.3 s in disposable fresh workspace) |
| Unit suite (`npm test`) | — | 10.52 s; 348 passed, 74 skipped |
| Build | — | 17.0 s primary / 26.4 s fresh workspace |
| Fresh workspace `npm ci` | — | 45,143 ms; 418 packages, 0 vulnerabilities |
| Fresh workspace missing-fixture prepare | 3,196 ms | 4,228 ms wall; generated and validated |
| Fresh workspace auto-generate in full E2E global setup | 4,499 ms | Triggered after deleting disposable fixture; 57 passed |

Repeatability: all five HLS Playwright cases passed in three consecutive runs without retries (`CI` unset), with the global setup prepare step reusing validated fixtures each run (302/346/409 ms internal) and no regenerated media or staging leftovers.

## 20. Fresh-Checkout Verification

A disposable clean workspace was created at `C:\Users\karti\AppData\Local\Temp\opencode\bug003-fresh-checkout` from `git ls-files -co --exclude-standard` (696 files, 7,727,531 bytes), explicitly excluding `node_modules/`, `.next/`, and `tests/fixtures/video/generated/` (confirmed absent). Sequence executed with CI retries unset:

| Step | Command | Result |
|---|---|---|
| 1 | `npm ci` | Exit 0; 418 packages installed, 0 vulnerabilities; 45,143 ms |
| 2 | `npm run fixtures:hls:prepare` | Missing fixture detected; `Generated and validated fixtures` (3,196 ms internal / 4,228 ms wall); 2 variants, 6 segments each |
| 3 | `npm run fixtures:hls:verify` | Exit 0; both variants 24 fps/48000 Hz/24 s; 3+3 caption cues |
| 4 | `npm run build` | Exit 0; 26,427 ms |
| 5 | `npm run test:e2e:hls` | Exit 0; global setup logged `Reused valid fixtures` (327 ms internal); **5 passed** (22.7 s; 24,839 ms total) |
| 6 | Remove only disposable `tests/fixtures/video/generated/` | Disposable generated directory confirmed absent; remaining `tests/fixtures/video` entries were only `generate-hls-fixture.ps1` and `hls-fixture.test.ts` |
| 7 | `npm run test:e2e -- --workers=2` | Exit 0; global setup logged `Generated and validated fixtures` (4,499 ms internal) for the missing fixture; **57 passed** (59.3 s; 61,143 ms total); generated fixture recreated in disposable workspace; zero dot-prefixed staging/backup leftovers |

No staging/backup siblings appeared in `tests/fixtures/video/` after prepare. The primary working directory's generated fixture was not deleted during baseline reproduction; only the disposable workspace fixture was removed as part of this fresh-checkout test (then automatically regenerated by the normal E2E run in that disposable workspace).

## 21. Application Behavior Impact

- Production code paths were not modified: `src/modules/enrollments/components/LessonVideoPlayer.tsx`, HLS.js playback logic, authentication, payments, and database behavior are unchanged.
- Test-only Playwright specs gained stronger caption label and cue loading assertions; existing assertions remain intact.
- `npm run test:e2e` now performs one global-setup fixture validation/preparation before Playwright workers start; when fixtures are already valid this adds ~0.3 s validation and no FFmpeg work. Unrelated specific non-HLS spec subsets skip preparation entirely.
- Developer experience improves: `fixtures:hls:prepare` prints concise status (`Reused valid` vs `Generated and validated`) and actionable tool/encoder/install guidance on failure. README documents prerequisites and commands. CI installs/verifies tooling before building/E2E.

## 22. Remaining Risks and Limitations

- **GitHub Actions runtime not executed:** the updated CI workflow was statically reviewed and diff-checked, but no remote CI run was triggered (commit/push/PR prohibited by task constraints). The apt install branch, encoder check, and Linux file behavior should be confirmed on the first real CI run.
- **Platform runtime coverage:** local execution was Windows-only. Linux/macOS behavior is designed via cross-platform Node APIs, argument-array spawning, and LF/UTF-8 normalization, but only exercised on Windows locally; CI covers Ubuntu on the next push.
- **FFmpeg build variability:** FFmpeg must provide `libx264` and `aac`; CI explicitly verifies both encoders. Local developers using stripped builds will receive encoder/tool guidance when generation fails.
- **FFmpeg version output differences:** FFprobe JSON fields (`avg_frame_rate`, `sample_rate`, `format.duration`) are stable across modern FFmpeg, but unusually old or custom builds could vary; validator reports detailed per-variant failures.
- **Subset detection heuristics:** global-setup argument parsing skips preparation for explicit non-HLS spec paths; commands using complex Playwright `--grep` patterns that match HLS test titles without naming HLS spec paths may skip auto-preparation (override with `HLS_FIXTURE_FORCE_PREPARE=1`; CI and full runs always prepare).
- **Generated media not committed by design:** fresh checkouts still start without media; `npm run fixtures:hls:prepare` (or automatic Playwright global setup) is required before directly reading fixture files. Browser/unit tests that do not need HLS remain unaffected.
- **PowerShell console encoding:** on Windows PowerShell 5.1, console display of Unicode paths can appear garbled depending on code page, but the actual filesystem path generated and verified correctly.
- **Existing unrelated working-tree changes and pre-existing mojibake elsewhere:** preserved untouched; only BUG-003-scoped HLS/video test strings were corrected.

## 23. Final Verification Status

**Verdict: `FIXED AND VERIFIED`**

Verified criteria:

- [x] Authoritative Node.js `.mjs` generator with argument-array child processes (no shell concatenation), cross-platform path handling, and thin PowerShell wrapper preserving `-OutputDir`/`-DurationSeconds`.
- [x] Media contract preserved and verified with real FFmpeg/FFprobe: 24 s, 24 FPS, H.264/AAC, 48000 Hz mono, 360p + 720p, 4 s VOD segments, 6 segments/variant, aligned GOP parameters, master playlist, English + Hindi WebVTT (UTF-8 no BOM/LF), synthetic local-only sources.
- [x] `fixtures:hls:generate`, `fixtures:hls:verify`, `fixtures:hls:prepare`, `test:e2e:hls` implemented; validator enforces 20 checks, FFprobe metadata, and actionable non-zero errors.
- [x] Preparation reuses valid fixtures, recovers missing/corrupt fixtures via staging+validation before replacement, preserves existing valid fixtures on failed generation, cleans only generator-owned artifacts, serializes concurrency with lock/token safety.
- [x] Playwright global setup prepares once per relevant run; existing server/timeouts/config preserved; non-HLS subset verified to skip FFmpeg; full E2E verified with one prepare log line.
- [x] CI E2E job updated in required order (checkout → Node 22 → npm ci → FFmpeg/FFprobe install/verify → encoder verification → Playwright Chromium deps → prepare → verify → build → E2E → failure artifacts); triggers/env/permissions/concurrency/other jobs preserved; no deployment/credentials.
- [x] Confirmed test-only HLS/video mojibake fixed; generated captions verified UTF-8 no BOM with Devanagari; production code untouched.
- [x] 24 regression tests added; all 348 unit tests pass (74 DB-gated skipped); typecheck, lint, build pass; `git diff --check` exit 0; generated/staging artifacts gitignored.
- [x] Five HLS Playwright tests pass three consecutive runs (5/5 each); full Playwright suite 57/57; fresh-checkout sequence completed (see Section 20).
- [x] No commit, push, deploy, PR, real env changes, production DB/Supabase connection, BUG-004 work, or production video behavior changes performed.

**Verified by:** QA engineering verification session, 2026-12-27.
