# BUG-006 - Vitest ESM/CommonJS Configuration Loader Warning

**QA verification date:** 2026-12-27
**Repository branch:** `feat/nexorium-platform-v1`
**Baseline commit:** `5762f86aa436abfc0f74dcd3eb55e84896ca49d2`
**Scope:** Resolve the Vite/Vitest native configuration loader ESM/CommonJS warning by migrating `vitest.config.ts` to `vitest.config.mts` with standards-based ESM path resolution (`fileURLToPath` + `import.meta.url`), updating the explicit config reference in `package.json`, and preserving all test discovery, aliases, `vite-node` compatibility, and developer workflows without adding `"type": "module"` or suppressing warnings.

## 1. Executive Summary

BUG-006 is fixed and verified. Before migration, every Vitest invocation emitted a Vite native config loader warning because `vitest.config.ts` used ESM `import`/`export default` syntax and CommonJS `__dirname` in a package without `"type": "module"`.

Migrating to `vitest.config.mts` with `fileURLToPath(new URL(..., import.meta.url))` eliminated the warning completely with zero suppression and zero package-wide module changes. All checks passed:
- Default discovery (`npx vitest list`): **73 files**, **375 static listed lines** (exact baseline match), **zero warnings**.
- Explicit `--config vitest.config.mts` and `--configLoader native`: **34/34 passed** each, **zero warnings**.
- Node.js native ESM import of `./vitest.config.mts`: resolved `@` and `server-only` aliases cleanly, **zero warnings**.
- `vite-node --config vitest.config.mts` alias check and `npm run notifications:process` guard check: resolved cleanly, **zero warnings**.
- Three consecutive `npm test` runs: **63 passed | 10 skipped (73 files), 396 passed | 74 skipped (470 tests)** each (20.58s, 30.73s, 31.67s).
- Sequential `npx vitest run --no-file-parallelism`: **63 passed | 10 skipped (73 files), 396 passed | 74 skipped (470 tests)** (117.72s).
- `npm run typecheck` (before & after build), direct `tsc --noEmit --strict ... vitest.config.mts`, `npm run lint`, and `npx eslint vitest.config.mts`: **Exit 0**.
- `npm run build`: **Exit 0** (62/62 static pages, `ƒ Proxy (Middleware)`, zero warnings).
- `npm run fixtures:hls:verify`: **Exit 0**.
- `npm run test:e2e:hls`: **5/5 passed** (19.1s).
- `npm run test:e2e -- --workers=2`: **57/57 passed** (1.0m).
- `git diff --check`: **Exit 0**.

**Verdict:** `FIXED AND VERIFIED`

## 2. Original Warning

Exact stderr warning captured before migration on every Vitest command:

```text
(!) Your Vite config uses features that are unsupported by `configLoader: 'native'`, which is planned to become the default in a future major version of Vite:
  - ESM syntax in a file loaded as CommonJS (vitest.config.ts:1:1). Use a `.mjs` extension or set `"type": "module"` in the closest package.json
Set `VITE_CONFIG_NATIVE_IGNORE_WARNING=true` to suppress this warning.
```

## 3. Installed Dependency Versions

| Package / Runtime | Installed Version |
|---|---|
| Node.js | `v24.12.0` |
| npm | `11.6.2` |
| `typescript` | `5.9.3` |
| `next` | `16.5.3` |
| `vite` | `8.4.6` |
| `vitest` | `5.1.2` |
| `vite-node` | `6.0.0` |
| `eslint` | `9.39.5` |
| `@playwright/test` | `1.65.2` |

## 4. Root Cause Analysis

1. `package.json` intentionally omits `"type": "module"` (CommonJS default for Node.js).
2. `vitest.config.ts` used ESM syntax (`import`, `export default`) alongside the CommonJS-only global `__dirname`.
3. Under Vite `8.4.6` / Vitest `5.1.2`, loading a `.ts` config file with ESM syntax in a CommonJS package triggers the `configLoader: 'native'` compatibility warning.

## 5. Official References

- Vitest Configuration: `https://vitest.dev/config/`
- Vite Configuration (`configLoader: 'native'`): `https://vite.dev/config/`
- Node.js ECMAScript Modules: `https://nodejs.org/api/esm.html`
- TypeScript Modules Reference: `https://www.typescriptlang.org/docs/handbook/modules/reference.html`

## 6. Migration Strategy

Minimal ESM configuration migration:
- Rename `vitest.config.ts` -> `vitest.config.mts` (explicit ESM TypeScript module extension recognized by Node.js, Vite, Vitest, and `vite-node` without altering `package.json` `"type"`).
- Replace `path.resolve(__dirname, ...)` with standards-based `fileURLToPath(new URL(..., import.meta.url))` from `node:url`.
- Update the sole explicit config reference in `package.json` (`notifications:process`).
- Do **not** add `"type": "module"` to `package.json`.
- Do **not** set `VITE_CONFIG_NATIVE_IGNORE_WARNING=true`.
- Do **not** upgrade any dependencies.

## 7. Files Renamed

| From | To |
|---|---|
| `vitest.config.ts` | `vitest.config.mts` |

## 8. Files Modified

| File | Change |
|---|---|
| `package.json` | Updated `notifications:process` script from `--config vitest.config.ts` to `--config vitest.config.mts` |
| `docs/delivery/OUTSTANDING_REQUIREMENTS.md` | Updated `QA-BUG-011` row to reflect BUG-006 completion (online `npm ci` prune remains pending) |
| `docs/qa/BUG-006-VITEST-ESM-MIGRATION.md` | Created this QA report |

## 9. Configuration Compatibility

Preserved settings in `vitest.config.mts`:
- `test.environment`: `"node"`
- `test.globals`: `false`
- `test.include`: `["src/**/*.test.ts", "src/**/*.test.tsx", "tests/**/*.test.ts"]`
- `resolve.alias["@"]`: `fileURLToPath(new URL("./src", import.meta.url))`
- `resolve.alias["server-only"]`: `fileURLToPath(new URL("./tests/mocks/server-only.ts", import.meta.url))`

No duplicate `vitest.config.ts` remains.

## 10. Module Alias Verification

- Node.js native ESM import (`node --input-type=module -e "import cfg from './vitest.config.mts'; ..."`):
  - `'@'` -> `C:\Users\karti\OneDrive\Documents\Nexorium_Ed_Tech\src`
  - `'server-only'` -> `C:\Users\karti\OneDrive\Documents\Nexorium_Ed_Tech\tests\mocks\server-only.ts`
- `vite-node --config vitest.config.mts` importing `@/modules/notifications/services/notification-outbox.service` and `server-only`: printed `VITE_NODE_ALIAS_OK function` and exited `0`.

## 11. Notification Worker Compatibility

- `package.json` `notifications:process` updated to `vite-node --config vitest.config.mts tests/db/process-notifications.ts`.
- Running `npm run notifications:process` resolved all modules cleanly with zero config warnings and exited cleanly at the database connectivity guard with `Worker unavailable. Check the isolated PostgreSQL test configuration.` (no production or shared DB accessed; no emails/notifications sent).

## 12. Test Discovery Comparison

| Metric | Pre-Migration (`vitest.config.ts`) | Post-Migration (`vitest.config.mts`) |
|---|---|---|
| `npx vitest list --filesOnly` | 73 files | 73 files |
| `npx vitest list` (static lines) | 375 lines | 375 lines |
| Full `npm test` files | 63 passed \| 10 skipped (73) | 63 passed \| 10 skipped (73) |
| Full `npm test` cases | 396 passed \| 74 skipped (470) | 396 passed \| 74 skipped (470) |
| ESM/CJS loader warning | Present | **Absent** |

## 13. Configuration Loader Verification

| Check | Command | Result | Warning |
|---|---|---|---|
| Default discovery | `npx vitest list --filesOnly` | 73 files (exit 0) | None |
| Explicit config | `npx vitest run --config vitest.config.mts src/__tests__/proxy.test.ts` | 34/34 passed (1.22s) | None |
| Native loader | `npx vitest run --configLoader native src/__tests__/proxy.test.ts` | 34/34 passed (1.15s) | None |
| Standard `npm test` | `npm test` | 396 passed \| 74 skipped | None |
| Sequential | `npx vitest run --no-file-parallelism` | 396 passed \| 74 skipped (117.72s) | None |
| `vite-node` alias check | `npx vite-node --config vitest.config.mts <scratch check>` | `VITE_NODE_ALIAS_OK function` | None |
| Node native ESM import | `node --input-type=module -e "import cfg from './vitest.config.mts'..."` | `CONFIG_OK node false` | None |
| Direct `tsc` strict check | `npx tsc --noEmit --strict --target ES2022 --module esnext --moduleResolution bundler --skipLibCheck vitest.config.mts` | Exit 0 | None |
| Direct ESLint check | `npx eslint vitest.config.mts` | Exit 0 | None |

## 14. Cross-Platform Verification

- **Verified (Windows 11, Node `v24.12.0`):** all checks above passed.
- **Verified (spaces + Unicode path resolution):** `fileURLToPath(new URL('./src', pathToFileURL('C:\\tmp\\path with spaces é\\vitest.config.mts')))` resolved to `C:\tmp\path with spaces é\src` and `...\tests\mocks\server-only.ts`.
- **Not executed:** Linux/Ubuntu CI runtime (no commit/push permitted), macOS runtime, Node.js 22 runtime (CI version). No platform-specific code or hardcoded absolute paths were introduced.

## 15. Previous Bug Regression Results

All previous bug regressions run as part of the full Vitest suite (396/396 passing) and Playwright E2E (57/57 passing, HLS 5/5 passing):
- BUG-001 SEO canonical & certificate share tests: passing.
- BUG-002 notification network isolation tests: passing.
- BUG-003 HLS fixture automation & verification (`npm run fixtures:hls:verify` + `npm run test:e2e:hls` 5/5): passing.
- BUG-004 Proxy migration tests (`src/__tests__/proxy.test.ts`, 34/34): passing.
- BUG-005 redirect cookie propagation tests (`src/__tests__/proxy-cookie-propagation.test.ts`, 14/14): passing.

## 16. Three Consecutive Test Results

| Run | Result | Duration | Config Warning |
|---|---|---|---|
| Run 1 | 63 passed \| 10 skipped (73 files), 396 passed \| 74 skipped (470 tests) | 20.58s | None |
| Run 2 | 63 passed \| 10 skipped (73 files), 396 passed \| 74 skipped (470 tests) | 30.73s* | None |
| Run 3 | 63 passed \| 10 skipped (73 files), 396 passed \| 74 skipped (470 tests) | 31.67s* | None |

\*Runs 2 and 3 executed concurrently on the same machine. Average across the 3 runs: **27.66s**.

## 17. Fresh Workspace Results

**NOT EXECUTED (offline sandbox):** Fresh-workspace `npm ci` requires registry network access, which is disabled in this environment. No additional dependencies or lockfile changes were introduced.

## 18. Before-and-After Warning Comparison

| Warning | Before BUG-006 | After BUG-006 |
|---|---|---|
| Vite/Vitest native config loader ESM/CJS warning | Present on every Vitest run | **Resolved (absent)** |
| Next.js middleware deprecation warning | Absent (fixed in BUG-004) | Absent |
| TypeScript errors/warnings | None | None |
| ESLint errors/warnings | None | None |
| Next.js production build warnings | None | None |

## 19. Remaining Limitations

- Fresh-workspace `npm ci` verification is `NOT EXECUTED` due to offline sandbox (no npm registry access).
- 74 PostgreSQL DB-gated tests remain skipped (no isolated disposable PostgreSQL instance available).
- Linux/macOS and Node 22 CI execution are `NOT EXECUTED` (no commit/push permitted).
- `tsconfig.json` does not glob `**/*.mts` (unchanged intentionally to avoid unnecessary tsconfig edits); `vitest.config.mts` was verified directly with `tsc --noEmit --strict ...`.

## 20. Final Verdict

**Verdict:** `FIXED AND VERIFIED`

Strict stop condition observed: no commit, push, deploy, PR, or follow-on task started.
