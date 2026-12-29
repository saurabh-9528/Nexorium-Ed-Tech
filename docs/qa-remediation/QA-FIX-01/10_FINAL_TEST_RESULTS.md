# QA-FIX-01 — Final Test Results

| Gate | Result | Exit | Evidence |
| :--- | :---: | :---: | :--- |
| `npm run typecheck` (pre-build) | **PASS** | `0` | `evidence/typecheck_pre.log` |
| `npm run lint` | **PASS** (`0` errors, `0` warnings) | `0` | `evidence/lint.log` |
| `npm test` (Vitest 5.1.2) | **56/56 active files, 286 PASS** (+11 new, 74 DB-gated skipped) | `0` | `evidence/vitest_unit.log` |
| `npm run build` (Next.js 16.5.3) | **PASS** (`62/62` static pages) | `0` | `evidence/next_build.log` |
| `npm run typecheck` (post-build) | **PASS** | `0` | `evidence/typecheck_post.log` |
| Playwright E2E Run 1 | **57/57 PASS** (`1.1m`) | `0` | `evidence/playwright_run1.log` |
| Playwright E2E Run 2 | **57/57 PASS** (`1.2m`) | `0` | `evidence/playwright_run2.log` |
| PG16 Regular DB (8 files) | **49/49 PASS** (`61.93s`) | `0` | `evidence/pg16_regular_suites.log` |
| PG16 Isolated Worker | **20/20 PASS** (`27.05s`) | `0` | `evidence/pg16_worker_suite.log` |
| PG16 Isolated Events | **5/5 PASS** (`4.41s`) | `0` | `evidence/pg16_events_suite.log` |
| **Total Unique Automated Tests** | **417 PASS** (`286 + 74 + 57`) | **`0`** | — |
