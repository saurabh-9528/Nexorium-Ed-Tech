# CI Workflow Verification (`P1-T01-CI`)

**Workflow File:** `.github/workflows/ci.yml`  
**Status:** **LOCALLY IMPLEMENTED — First GitHub Actions run pending push**

## Jobs Configured

1. **`quality-and-build`** (Ubuntu, Node 22, `npm ci`):
   - `npm run typecheck`
   - `npm run lint`
   - `npm test`
   - `npm run build`
   - `npm run typecheck` (post-build)
2. **`postgres-integration`** (Ubuntu, Node 22, ephemeral `postgres:16` service):
   - Applies `tests/db/bug017-bootstrap.sql` + all 16 `supabase/migrations/*.sql` in sorted filename order.
   - Runs all 8 regular DB suites with `--no-file-parallelism`.
   - Runs isolated `notification-worker.db.test.ts` (`NEXORIUM_ISOLATED_OUTBOX=1`) on a clean empty DB.
   - Runs isolated `business-events.db.test.ts` (`NEXORIUM_EVENT_INTEGRATION=1`) on a clean empty DB.
3. **`e2e`** (Ubuntu, Node 22, Playwright Chromium):
   - `npx playwright install --with-deps chromium`
   - `npm run build`
   - `npm run test:e2e -- --workers=2`
   - Uploads `playwright-report/` and `test-results/` on failure (7-day retention).

## Security Posture
- Minimal permissions (`permissions: contents: read`).
- Zero embedded secrets; synthetic placeholder env values only.
- No automatic production deployment configured.
