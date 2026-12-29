# QA-FIX-01 — Database Reliability Results (PG16)

- **Migrations:** 16/16 applied cleanly on fresh disposable PostgreSQL 16 (port `55434`).
- **5× consecutive `courses.db.test.ts` runs (`20,000ms` explicit timeout):**
  - Run 1: exit `0`, `11,897 ms`
  - Run 2: exit `0`, `11,499 ms`
  - Run 3: exit `0`, `8,629 ms`
  - Run 4: exit `0`, `7,693 ms`
  - Run 5: exit `0`, `8,103 ms`
- **Full DB suites:** Regular **8/8 files, 49/49 PASS** (`61.93s`); Worker **20/20 PASS** (`27.05s`); Events **5/5 PASS** (`4.41s`).
- **Cleanup:** `PG16_FIX01_CLEANUP=1`.
