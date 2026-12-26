# P1-T03 — BUG-016: Protected Video Playback & Signed Mux Integration

| Field | Value |
| :--- | :--- |
| Bug ID | BUG-016 |
| Task ID | P1-T03 |
| Priority | P0 — Critical |
| Phase | Remediation Phase 1 — Critical Bug Resolution |
| Status | **IMPLEMENTED AND LOCALLY VERIFIED** (Pending Mux Dashboard / Staging Verification & PM Review) |
| Date | 2026-12-26 |
| Branch / Base commit | `feat/nexorium-platform-v1` @ `5623f4087a1ccd3fb2e5148e24cb954eb1c387a2` (all work uncommitted) |
| Tracker | [ISSUE_TRACKER.md](../ISSUE_TRACKER.md) |

---

## 1. Executive Summary

Previously, `MuxVideoStreamingProvider` silently fell back to returning unsigned `https://stream.mux.com/<playbackId>.m3u8` URLs whenever `MUX_SIGNING_KEY_ID` or `MUX_SIGNING_PRIVATE_KEY` was missing; `getCourseDetailBySlug` inlined protected playback URLs directly into SSR/syllabus payloads; `env.ts` and `.env.example` omitted both signing variables; and `MyLearningWorkspace.tsx` displayed raw `Stream: <url>` text directly in the student UI.

P1-T03 resolves **BUG-016** defensively while preserving all payment remediation work (P1-T01, P1-T01-C1, P1-T02, P1-T02-F1, P1-T02-F1-C1):

- **Fail-closed signed Mux adapter (`src/shared/lib/video/mux.adapter.ts`):** Defaults to `policy: "signed"`. Missing or invalid signing keys throw typed `VideoPlaybackError(503, ...)` and **never** fall back to an unsigned URL. Supports PEM (with `\n` escapes) and base64-encoded PEM, validates RSA key type via `crypto.createPrivateKey`, bounds TTL to `[60, 14400]`s (default `3600`s), and signs official Mux RS256 playback JWTs (`alg: "RS256"`, `typ: "JWT"`, `kid`, `sub`, `aud: "v"`, `exp`). Explicit `{ policy: "public" }` is used strictly for intentional free-preview lessons.
- **Dedicated playback endpoint (`GET /api/v1/courses/[courseId]/lessons/[lessonId]/playback`):** Validates course existence/publication, lesson-to-course membership, active authenticated account, owning instructor/admin or `active`/`completed` enrollment, and returns minimal JSON with strict `Cache-Control: private, no-store, no-cache, must-revalidate`, `Pragma: no-cache`, and `Expires: 0` headers.
- **Syllabus safety (`courses.service.ts`):** `getCourseDetailBySlug` no longer inlines protected lesson `playbackUrl` values (missing signing config never breaks course detail or learning dashboard pages).
- **On-demand student player (`LessonVideoPlayer.tsx`):** Replaces raw `Stream: <url>` text in `MyLearningWorkspace.tsx`, fetches signed URLs only on demand, never renders raw playback URLs as visible text, cleans up abort controllers and expiry timers on unmount, and re-verifies server entitlement on renewal.

---

## 2. Confirmed Root Cause

1. `src/shared/lib/video/mux.adapter.ts` returned `{ hlsUrl: baseUrl, isSigned: false, expiresAt: null }` when signing keys were absent.
2. `src/modules/courses/services/courses.service.ts` called `videoProvider.getPlaybackInfo` inline during syllabus fetch for protected lessons.
3. `src/shared/lib/env.ts` and `.env.example` did not declare `MUX_SIGNING_KEY_ID` or `MUX_SIGNING_PRIVATE_KEY`.
4. `src/modules/enrollments/components/MyLearningWorkspace.tsx` rendered `Stream: {lesson.playbackUrl}` as visible student-facing text.

---

## 3. Official Mux Documentation References

Consulted official Mux documentation (`mux.com`):
- Signed Playback URLs & RS256 JWT claims (`kid`, `sub`, `aud: "v"`, `exp`)
- Signing Keys configuration (`MUX_SIGNING_KEY_ID` / `MUX_SIGNING_PRIVATE_KEY`, PEM & base64 formats)
- Playback Policies (`playback_policies: ["signed"]` vs `["public"]`)
- Official Node.js SDK (`@mux/mux-node`) reference

*Dependency note:* `@mux/mux-node` installation was attempted inside the offline sandbox and cancelled due to no network access. Consistent with the minimal-dependency guideline, standard library `node:crypto` (`createPrivateKey`, `createSign("RSA-SHA256")`) implements the exact official Mux RS256 JWT specification, verified for interoperability via `crypto.createVerify("RSA-SHA256")` against the matching RSA public key.

---

## 4. Environment Configuration

Added to `src/shared/lib/env.ts` (server-only `serverEnvSchema`, never in `publicEnvSchema`) and `.env.example` (placeholders only):

| Variable | Scope | Format | Required For |
| :--- | :--- | :--- | :--- |
| `MUX_SIGNING_KEY_ID` | Server-only | Mux Signing Key ID (`kid`) | Protected signed playback |
| `MUX_SIGNING_PRIVATE_KEY` | Server-only | RSA private key PEM (literal `\n` escapes) or base64-encoded PEM | Protected signed playback |

No real `.env` files were modified. Unconfigured local development keeps unrelated pages and free-preview playback working while returning controlled `503` for protected playback requests.

---

## 5. Provider-Side Policy Requirements (EXTERNAL VERIFICATION PENDING)

Application-side JWT signing alone does **not** prove existing Mux assets enforce signed playback. Before staging/production sign-off:
- [ ] Verify every protected Mux asset uses `playback_policies: ["signed"]` (not `["public"]`).
- [ ] Confirm `MUX_SIGNING_KEY_ID` matches an active RS256 Signing Key in the target Mux environment.
- [ ] Verify unsigned requests to protected playback IDs are rejected by `stream.mux.com`.
- [ ] Verify signed playback URLs issued by `/api/v1/courses/[courseId]/lessons/[lessonId]/playback` play successfully in staging.
- [ ] Verify expired tokens are rejected by Mux and renewed cleanly via **Renew Playback**.

---

## 6. Verification Results

### 6.1 Quality Gates & Build
- `npm run typecheck` — **exit 0**
- `npm run lint` — **exit 0** (0 errors, 0 warnings)
- Clean `npm run build` — **exit 0** (**62/62 static pages**, including `/api/v1/courses/[courseId]/lessons/[lessonId]/playback`)

### 6.2 Regular Automated Tests (`npm test`, DB env unset)
- **exit 0** — **33 passed | 3 skipped (36 files); 184 passed | 40 skipped (224 tests)**
- Newly added BUG-016 tests (+19 unique tests above 165 baseline):
  - `src/shared/lib/video/__tests__/mux.adapter.test.ts` — **7 passed**
  - `src/modules/courses/__tests__/protected-video-playback.test.ts` — **12 passed**

### 6.3 Playwright E2E & Browser Evidence
- `npm run test:e2e` — **15/15 passed**, natural exit (`E2E_EXIT=0`, 49.04s, `LISTENING_3000=0`)
  - 5 `public-and-auth-flows.spec.ts`
  - 5 `paid-checkout.spec.ts` (360/375/768/1024/1440px)
  - 5 `protected-video.spec.ts` (360/375/768/1024/1440px — **+5 new E2E tests**)
- Screenshots saved under `docs/remediation/phase-1/evidence/P1-T03/` (**20 PNG files**: `idle`, `config-unavailable`, `enrollment-required`, `expired` across all 5 viewports; 0 horizontal overflows; zero raw playback URLs or credentials). Clearly labeled as synthetic local UI verification (not Mux-hosted playback).

### 6.4 Database-Backed Payment Regression Suite
- Verified via `run-p1-t02-f1-c1-db.ps1` on disposable PostgreSQL 16 (recorded in final report after completion).

---

## 7. Files Created and Modified

### Created in P1-T03
- `src/app/api/v1/courses/[courseId]/lessons/[lessonId]/playback/route.ts`
- `src/modules/enrollments/components/LessonVideoPlayer.tsx`
- `src/shared/lib/video/__tests__/mux.adapter.test.ts`
- `src/modules/courses/__tests__/protected-video-playback.test.ts`
- `tests/e2e/protected-video.spec.ts`
- `docs/remediation/phase-1/evidence/P1-T03/*.png` (20 synthetic screenshots)
- `docs/remediation/phase-1/P1-T03-protected-video-playback.md`

### Modified in P1-T03
- `src/shared/lib/video/types.ts`
- `src/shared/lib/video/mux.adapter.ts`
- `src/shared/lib/env.ts`
- `.env.example`
- `src/modules/courses/services/courses.service.ts`
- `src/modules/enrollments/components/MyLearningWorkspace.tsx`
- `docs/remediation/ISSUE_TRACKER.md`

---

## 8. Remaining BUG-022 Scope & Preserved Follow-Ups

- **BUG-022 (out of scope for P1-T03):** Full HLS adaptive player integration (`hls.js` / Mux Player), thumbnail/storyboard signed tokens (`aud: "t"` / `"s"`), playback telemetry, and caption tracks.
- **Preserved payment follow-ups:** `P1-T01-CI`, hosted Razorpay test-mode checkout, actual provider recovery verification, staging migrations (`000001` → `000002` → preflight → `000003`), historical payment reconciliation, and production deployment approval.
