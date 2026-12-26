# 06 — BUG-016 Protected Video Playback Regression Audit

- **Status:** **PASS (Local)** — Mux Dashboard policy & real hosted playback pending.
- **Evidence:** `mux.adapter.test.ts` (**7/7**), `protected-video-playback.test.ts` (**12/12**), `protected-video.spec.ts` (**5/5** viewports, 20 screenshots).

## Verification Summary
- **No unsigned fallback:** `MuxVideoStreamingProvider` defaults to `policy: "signed"`, validates RSA key (`createPrivateKey`, `asymmetricKeyType === "rsa"`), and throws `VideoPlaybackError(503)` when `MUX_SIGNING_KEY_ID` or `MUX_SIGNING_PRIVATE_KEY` is missing/invalid.
- **Explicit public previews:** Free-preview lessons on published courses explicitly pass `{ policy: "public" }`.
- **Server-side authorization:** `GET /api/v1/courses/[courseId]/lessons/[lessonId]/playback` verifies course publication, lesson-to-course membership, active user account, owning instructor/admin or `active`/`completed` enrollment.
- **Caching & secrets:** All responses set `Cache-Control: private, no-store, no-cache, must-revalidate`, `Pragma: no-cache`, `Expires: 0`. Signing variables are strictly in `serverEnvSchema`.
- **Cryptographic library review:** Uses Node.js standard library `node:crypto` (`createSign("RSA-SHA256")`) matching official Mux RS256 JWT spec (`kid`, `sub`, `aud: "v"`, `exp`). Interoperability verified locally via `crypto.createVerify("RSA-SHA256")`. `@mux/mux-node` is not installed (offline sandbox / minimal-dependency choice).
- **Frontend:** `LessonVideoPlayer` fetches on demand, hides raw playback URLs, cleans up timers/abort controllers on unmount, and re-verifies entitlement on renewal.
- **TC-001..TC-035 mapping:** All 35 scenarios are covered across the 19 regular tests (`7` adapter + `12` service) and 5 responsive Playwright E2E tests, except real Mux-hosted playback and provider-side asset policy enforcement (**EXTERNAL VERIFICATION PENDING**).
