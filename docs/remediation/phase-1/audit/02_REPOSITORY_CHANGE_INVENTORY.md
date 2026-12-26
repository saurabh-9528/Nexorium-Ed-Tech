# 02 — Repository Change Inventory

- **Repository root:** `C:/Users/karti/OneDrive/Documents/Nexorium_Ed_Tech`
- **Branch:** `feat/nexorium-platform-v1`
- **HEAD:** `5623f4087a1ccd3fb2e5148e24cb954eb1c387a2`
- **Staged files:** None (`git diff --cached --stat` empty)
- **Modified tracked files:** 22
- **Baseline hashed Phase 1 files:** 52 (tracked modified + untracked source/tests/migrations/docs excluding `audit/`, `evidence/`, `debug.log`)

## Modified Tracked Files

| File | Associated Task | Responsibility / Purpose |
| :--- | :--- | :--- |
| `.env.example` | P1-T02, P1-T03 | Documents `NEXT_PUBLIC_RAZORPAY_KEY_ID`, `MUX_SIGNING_KEY_ID`, `MUX_SIGNING_PRIVATE_KEY` |
| `README.md` | P1-T01/C1 | Status summary (outdated relative to P1-T02/T03 — see Report 13) |
| `docs/api-documentation.md` | P1-T01/C1 | Webhook/settlement API docs (does not yet list playback/verify/status routes) |
| `docs/database-schema.md` | P1-T01/C1 | Schema docs for `000001`/`000002` (missing `000003` — see Report 13) |
| `docs/development-progress.md` | P1-T01/C1 | Progress log |
| `docs/security.md` | P1-T01/C1 | Security notes |
| `playwright.config.ts` | P1-T02-F1-C1 | Wires `globalSetup`/`globalTeardown` instead of `webServer` |
| `src/app/(public)/courses/[slug]/page.tsx` | P1-T02 | Passes `studentId={viewer?.userId}` into `CourseDetailView` |
| `src/modules/courses/components/CourseDetailView.tsx` | P1-T02 | Renders `PaidCourseCheckout` for eligible paid courses |
| `src/modules/courses/services/courses.service.ts` | P1-T03 | Removes inline protected URLs; adds `getLessonPlaybackAccess` |
| `src/modules/enrollments/components/MyLearningWorkspace.tsx` | P1-T03 | Replaces raw `Stream:` URL text with `LessonVideoPlayer` |
| `src/modules/payments/__tests__/payments.service.test.ts` | P1-T01/C1 | Expanded webhook & reconciliation service tests (17 tests) |
| `src/modules/payments/repositories/payments.repository.ts` | P1-T01/T02/F1 | Settlement RPC, verification/status lookups, coordination RPCs |
| `src/modules/payments/schemas/payments.schema.ts` | P1-T02 | Strict Zod schemas for checkout verify and status query |
| `src/modules/payments/services/payments.service.ts` | P1-T01/T02/F1 | Atomic settlement handler, checkout verify/status, two-phase order coordination |
| `src/modules/payments/types/payments.types.ts` | P1-T01/T02/F1 | Outcome, session, display status, and reservation DTO types |
| `src/shared/lib/env.ts` | P1-T02, P1-T03 | Optional `NEXT_PUBLIC_RAZORPAY_KEY_ID`, server-only `MUX_SIGNING_*` |
| `src/shared/lib/payments/razorpay.adapter.ts` | P1-T02, P1-T02-F1 | `getPublicKeyId`, `AbortSignal.timeout(10_000)`, `GatewayOrderError`, `findOrderByReceipt` |
| `src/shared/lib/payments/types.ts` | P1-T02, P1-T02-F1 | `getPublicKeyId`, `GatewayOrderError`, optional `findOrderByReceipt` |
| `src/shared/lib/video/mux.adapter.ts` | P1-T03 | Fail-closed RS256 signing, PEM/base64 parsing, TTL bounds, explicit `public` policy |
| `src/shared/lib/video/types.ts` | P1-T03 | `VideoPlaybackPolicy`, `VideoPlaybackOptions`, `VideoPlaybackError` |
| `src/tests/security/rbac-and-isolation.test.ts` | P1-T01 | Preserves RBAC and isolation coverage (6 tests) |

## Untracked Implementation, Migration & Test Files

- `supabase/migrations/20261226000001_bug017_atomic_payment_settlement.sql` (P1-T01)
- `supabase/migrations/20261226000002_bug017_c1_reconciliation_hardening.sql` (P1-T01-C1)
- `supabase/migrations/20261226000003_bug007_order_coordination.sql` (P1-T02-F1)
- `src/app/api/v1/payments/verify/route.ts` (P1-T02)
- `src/app/api/v1/payments/status/route.ts` (P1-T02)
- `src/app/api/v1/courses/[courseId]/lessons/[lessonId]/playback/route.ts` (P1-T03)
- `src/modules/payments/lib/razorpay-checkout.ts` (P1-T02)
- `src/modules/payments/components/PaidCourseCheckout.tsx` (P1-T02)
- `src/modules/enrollments/components/LessonVideoPlayer.tsx` (P1-T03)
- `src/modules/payments/__tests__/payments.settlement.db.test.ts` (27 tests)
- `src/modules/payments/__tests__/payments.order-coordination.db.test.ts` (9 tests)
- `src/modules/payments/__tests__/payments.order-coordination.e2e-db.test.ts` (4 tests)
- `src/modules/payments/__tests__/payments.order-coordination.service.test.ts` (6 tests)
- `src/modules/payments/__tests__/payments.checkout.service.test.ts` (21 tests)
- `src/modules/payments/__tests__/razorpay-checkout.test.ts` (30 tests)
- `src/modules/courses/__tests__/course-detail-checkout-ui.test.tsx` (5 tests)
- `src/modules/courses/__tests__/protected-video-playback.test.ts` (12 tests)
- `src/shared/lib/video/__tests__/mux.adapter.test.ts` (7 tests)
- `tests/db/bug017-bootstrap.sql`, `tests/db/bug017-reconciliation-audit.sql`, `tests/db/bug007-order-migration-preflight.sql`
- `tests/e2e/global-setup.ts`, `tests/e2e/global-teardown.ts`, `tests/e2e/paid-checkout.spec.ts`, `tests/e2e/protected-video.spec.ts`
- `docs/remediation/ISSUE_TRACKER.md`, `docs/remediation/phase-1/*.md`, `docs/remediation/phase-1/evidence/P1-T0{2,3}/*.png`

## Hygiene Scan
- **TODO / FIXME / HACK / `console.log` in Phase 1 `src/` files:** `0` matches.
- **Dependency manifest changes (`package.json`):** None added in Phase 1 remediation.
- **Unexpected changes outside Phase 1:** `debug.log` exists as untracked root artifact (pre-existing).
