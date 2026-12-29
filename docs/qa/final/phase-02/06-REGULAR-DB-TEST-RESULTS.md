# Phase 02 - Group A: Regular DB Integration Test Results

- **Database:** `nexorium_ci_test` (isolated disposable PG 16.16)
- **Flags:** `NEXORIUM_ISOLATED_OUTBOX` unset, `NEXORIUM_EVENT_INTEGRATION` unset
- **Command:** `npx vitest run --no-file-parallelism` + all 8 explicit DB test files:
  1. `src/modules/payments/__tests__/payments.settlement.db.test.ts`
  2. `src/modules/payments/__tests__/payments.order-coordination.db.test.ts`
  3. `src/modules/payments/__tests__/payments.order-coordination.e2e-db.test.ts`
  4. `src/modules/assessments/__tests__/assessments.db.test.ts`
  5. `src/modules/courses/__tests__/courses.db.test.ts`
  6. `src/modules/enrollments/__tests__/lesson-progress.db.test.ts`
  7. `src/modules/notifications/__tests__/notification-outbox.db.test.ts`
  8. `src/modules/colleges/__tests__/college-approval.db.test.ts`

## Results

- **Round 1:** **8/8 files passed, 49/49 tests passed, 0 failed, 0 skipped** (Vitest `70.25s`, wall `74,935ms`, exit `0`).
- **Round 2:** **8/8 files passed, 49/49 tests passed, 0 failed, 0 skipped** (Vitest `57.91s`, wall `63,850ms`, exit `0`).
