# Phase 01 - Unit Test Results (Vitest)

**Environment (CI-equivalent synthetic):**
- `NEXT_PUBLIC_APP_URL=http://localhost:3000`
- `NEXT_PUBLIC_SUPABASE_URL=https://placeholder.supabase.co`
- `NEXT_PUBLIC_SUPABASE_ANON_KEY=placeholder-anon-key`
- `SUPABASE_SERVICE_ROLE_KEY=placeholder-service-role-key`

## Three Strictly Sequential Full-Suite Runs (`npm test`)

| Run | Start (IST) | End (IST) | Duration | Files | Cases | Passed | Skipped | Failed | Timeouts / Warnings | Exit |
|---|---|---|---|---|---|---|---|---|---|---|
| Run 1 | `16:38:38.335` | `16:38:54.924` | `14.35s` | 73 (63p/10s) | 470 | 396 | 74 | 0 | 0 / 0 | 0 |
| Run 2 | `16:39:04.136` | `16:39:21.491` | `15.29s` | 73 (63p/10s) | 470 | 396 | 74 | 0 | 0 / 0 | 0 |
| Run 3 | `16:39:29.232` | `16:39:46.201` | `14.74s` | 73 (63p/10s) | 470 | 396 | 74 | 0 | 0 / 0 | 0 |

- **Average duration:** `14.79s`
- **Unhandled rejections / unexpected network attempts:** None observed.
- **Vitest ESM/CJS config warning:** Absent across all runs.

## Sequential Execution (`npx vitest run --no-file-parallelism`)

- **Duration:** `66.32s`
- **Result:** 63 passed | 10 skipped (73 files), **396 passed | 74 skipped (470 tests)**, exit `0`, zero warnings.

## BUG-002 Environment Matrix (`notification-isolation.test.ts` + `src/tests/regression/`)

| Env | Description | Result | Warnings |
|---|---|---|---|
| A | No Supabase env vars | 2/2 files, 9/9 passed (`2.98s`) | None |
| B | Only `NEXT_PUBLIC_APP_URL` | 2/2 files, 9/9 passed (`2.99s`) | None |
| C | Only placeholder Supabase vars | 2/2 files, 9/9 passed (`2.92s`) | None |
| D | Full CI-equivalent env | 2/2 files, 9/9 passed (`2.56s`) | None |

## Targeted Regression Suite (BUG-001..005)

`npm test -- --run src/shared/lib/seo/__tests__/ src/modules/notifications/__tests__/notification-isolation.test.ts tests/fixtures/video/hls-fixture.test.ts src/__tests__/proxy.test.ts src/__tests__/proxy-cookie-propagation.test.ts`
Result: **7/7 files, 104/104 passed (`3.17s`), exit 0, zero warnings.**
