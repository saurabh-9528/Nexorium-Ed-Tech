# Phase 03 - Automated Regression Results

| Command / Suite | Result | Duration | Notes |
|---|---|---:|---|
| `npx vitest run src/modules/auth/__tests__/ src/__tests__/proxy.test.ts src/__tests__/proxy-cookie-propagation.test.ts src/tests/security/rbac-and-isolation.test.ts` | **7/7 files, 72/72 passed** | `2.32s` | Zero warnings |
| `npm run typecheck` | **Exit 0** | — | Zero errors |
| `npm run lint` | **Exit 0** | — | Zero errors |
| `npm test` | **63 passed \| 10 skipped (73), 396 passed \| 74 skipped (470)** | `15.98s` | 74 DB tests have Phase 02 evidence (100% passed there) |
| `npx playwright test tests/e2e/public-and-auth-flows.spec.ts tests/e2e/batch04-c1-auth-and-public.spec.ts --workers=2` | **7/7 passed** | `7.9s` | Auth/public smoke & polish |
| 10-viewport × 5-route responsive auth UI check | **50/50 passed** | `~40s` | Zero overflow/console/page errors |
