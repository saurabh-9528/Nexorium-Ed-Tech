# Nexorium Ed Tech

Pan-India EdTech platform connecting students from partner, non-partner, and unlisted colleges with structured HLS video courses, graded assignments, mentored team projects, verifiable certificates, internships, and placements.

> **Delivery Status (2026-12-27):** Locally verified across Batches 01–05 & QA-FIX-01 (**16 migrations**, **27 `page.tsx` routes**, **72 `route.ts` files** — 71 `/api/*` + 1 `/auth/callback`). **Production deployment is NOT yet authorized** — live provider verification (`EXT-RZP-1/2`, `EXT-MUX-1/2`, `EXT-DB-1/2`, `EXT-PROD-1`, `RESEND_API_KEY`, `BUG-015`, `DEP-AUDIT-1`) remains open in [`docs/delivery/OUTSTANDING_REQUIREMENTS.md`](docs/delivery/OUTSTANDING_REQUIREMENTS.md).

## Technology Stack

- **Framework:** Next.js `16.5.3` (App Router, Turbopack), React `19.3.1`, TypeScript `5.9.3`
- **Styling:** Tailwind CSS `4.3.5` with custom Emerald/Stone design tokens (`src/app/globals.css`)
- **Validation:** Zod `4.6.7`
- **Database & Auth:** Supabase (PostgreSQL 16, Row-Level Security, Storage)
- **Payments:** Razorpay Standard Checkout + atomic PostgreSQL settlement RPCs
- **Video:** Mux signed playback (`RS256` JWT) + `hls.js@1.7.5` adaptive HLS player with durable resume
- **Email & Notifications:** PostgreSQL transactional outbox, worker route, reconciliation RPC, Resend adapter (15 templates)
- **Rate Limiting:** Upstash Redis (bounded in-memory fallback with lazy expiry eviction in local dev)
- **Testing:** Vitest `5.1.2`, disposable PostgreSQL 16 suites, Playwright `1.65.2` Chromium E2E, ESLint `9.39.5`
- **Runtime:** Node.js `22+` (CI uses Node `22`; verified locally on Node `24.12.0`)

## Setup & Local Development

1. Install dependencies:
   ```bash
   npm install
   ```
2. Copy environment template (never commit real secrets):
   ```bash
   cp .env.example .env.local
   ```
3. Run development server:
   ```bash
   npm run dev
   ```

## Database Migrations (16 Forward-Only Files)

Apply all SQL files under `supabase/migrations/` in filename order:
- `20261203000001`–`20261203000007`: Core RBAC/RLS, auth triggers, colleges/storage, LMS, payments/certificates, projects/career, community/notifications/analytics.
- `20261226000001`–`20261226000002`: Atomic Razorpay webhook settlement & reconciliation hardening (`BUG-017`).
- `20261226000003`: Payment order coordination & reservation RPCs (`BUG-007`).
- `20261226000004`: Durable lesson progress & cross-device resume (`BUG-022`).
- `20261226000005`–`20261226000007`: Notification outbox, worker RPCs, and tenant-scoped recipient RPCs (`BUG-032`).
- `20261227000001`: Idempotent missing notification intent reconciliation RPC (`BUG-032`).
- `20261227000002`: Atomic college addition approval RPC (`BUG-049`).

## Quality & Verification Commands

```bash
npm run typecheck
npm run lint
npm test
npm run build
npm run test:e2e -- --workers=2
```

### Synthetic HLS Test Fixtures

Real adaptive HLS browser tests (`tests/e2e/adaptive-hls-*.spec.ts` and the full Playwright run) use local-only synthetic media under `tests/fixtures/video/generated/` (gitignored; never commit generated media). FFmpeg and FFprobe must be installed on `PATH` (or configured with `HLS_FFMPEG_PATH` / `HLS_FFPROBE_PATH`):

- Windows: `winget install --id Gyan.FFmpeg -e --scope user` (or `choco install ffmpeg`)
- Ubuntu/Debian: `sudo apt-get update && sudo apt-get install -y ffmpeg`
- macOS: `brew install ffmpeg`

The bundled `ffmpeg` package must provide the `libx264` and `aac` encoders. Manage the fixture with the cross-platform Node.js tooling:

```bash
npm run fixtures:hls:generate   # generate 24s 360p/720p HLS + English/Hindi WebVTT via FFmpeg
npm run fixtures:hls:verify     # validate playlists, segments, captions, and FFprobe metadata
npm run fixtures:hls:prepare    # reuse valid fixtures, or recover missing/corrupt ones via staging
npm run test:e2e:hls            # run only the adaptive HLS Playwright specs
```

`npm run test:e2e` invokes `fixtures:hls:prepare` once automatically in Playwright global setup before workers start (valid fixtures are reused without re-encoding; unrelated non-HLS browser subsets skip FFmpeg). The legacy `tests/fixtures/video/generate-hls-fixture.ps1` script is retained as a thin compatibility wrapper around the same Node.js generator.

DB-backed Vitest suites (`*.db.test.ts`) require a disposable loopback PostgreSQL 16 database (`NEXORIUM_TEST_DATABASE_URL`, `NEXORIUM_PSQL_PATH`, and dedicated flags `NEXORIUM_ISOLATED_OUTBOX=1` / `NEXORIUM_EVENT_INTEGRATION=1` for isolated notification suites).

## Documentation Map

- Completion & tracking: [`docs/delivery/CLIENT_DELIVERY_TRACKER.md`](docs/delivery/CLIENT_DELIVERY_TRACKER.md)
- Outstanding external/founder items: [`docs/delivery/OUTSTANDING_REQUIREMENTS.md`](docs/delivery/OUTSTANDING_REQUIREMENTS.md)
- Design system: [`docs/delivery/BATCH_04_DESIGN_SYSTEM.md`](docs/delivery/BATCH_04_DESIGN_SYSTEM.md)
- Issue tracker: [`docs/remediation/ISSUE_TRACKER.md`](docs/remediation/ISSUE_TRACKER.md)
- Architecture & security: [`docs/architecture.md`](docs/architecture.md), [`docs/security.md`](docs/security.md), [`docs/roles-and-permissions.md`](docs/roles-and-permissions.md)
