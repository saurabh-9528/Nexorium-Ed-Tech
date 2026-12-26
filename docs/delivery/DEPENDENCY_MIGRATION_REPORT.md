# Dependency Migration Report — Batch 05-C1

**Date:** 2026-12-27  
**Environment:** Windows PowerShell 5.1, Node.js `v24.12.0`, npm `11.6.2`  
**Network Status:** Offline sandbox (`npm ping` failed: `ENOTFOUND registry.npmjs.org`)

---

## 1. Root Causes of All 6 Owner-Reported Findings

Actual `npm ls next postcss zod vitest tinypool @vitest/mocker --all` & `npm explain` output:

| # | Package | Installed Version | Dependency Path | Scope | Remediation Path |
| :--- | :--- | :--- | :--- | :--- | :--- |
| 1 | `postcss` | `8.4.31` *(nested)* | `next@15.5.31 -> postcss@8.4.31` | Production | Root `postcss@8.5.34` is already clean for `@tailwindcss/postcss@4.3.5` and `vite@7.3.8`. Only **Next.js 16** (or upstream Next.js unpinning `postcss@8.4.31`) replaces the nested copy. |
| 2 | `next` | `15.5.31` | Direct prod dependency (`^15.3.0`) | Production | Dry-run `15.5.29 -> 15.5.31` left `postcss@8.4.31` pinned. Controlled upgrade candidate: `next@16.5.3` + `eslint-config-next@16.5.3`. |
| 3 | `zod` | `3.25.76` | Direct prod dependency (`^3.24.2`) | Production | Controlled upgrade candidate: `zod@4.6.7`. |
| 4 | `vitest` | `3.2.7` | Direct dev dependency (`^3.1.1`) | Dev | Controlled upgrade candidate: `vitest@5.1.2`. |
| 5 | `@vitest/mocker` | `3.2.7` | `vitest@3.2.7 -> @vitest/mocker@3.2.7` | Dev | Resolved by upgrading `vitest`. |
| 6 | `tinypool` | `1.1.1` | `vitest@3.2.7 -> tinypool@1.1.1` | Dev | Resolved by upgrading `vitest`. |

## 2. Source Compatibility Audit & Applied Safe Prep

### A. Zod `3.25.76 -> 4.6.7`
- **Breaking single-arg `z.record(...)` found and fixed (2 sites):**
  - `src/modules/notifications/repositories/notification-outbox.repository.ts:12` → `z.record(z.string(), z.unknown())`
  - `src/modules/notifications/services/notification-content.ts:53` → `z.record(z.string(), z.union([line,z.number().finite()]))`
  - Both edits are **backward-compatible with Zod v3 AND forward-compatible with Zod v4**.
- `src/shared/lib/api-response.ts` and `src/shared/lib/env.ts` already use `error.issues` (Zod v4 compatible).
- `z.string().uuid()`, `.url()`, `.email()`, `.datetime({ offset: true })` are used across routes/schemas; test against Zod v4 strictness during owner-side run (follow-up modernization to `z.uuid()` etc. optional).

### B. Next.js `15.5.31 -> 16.5.3`
- `next.config.ts` is minimal (`poweredByHeader: false`, `reactStrictMode: true`).
- All `cookies()` and `headers()` call sites (3 total) are **already `await`ed**.
- `src/middleware.ts` uses `export async function middleware(request: NextRequest)` — verify Next.js 16 deprecation warning / `proxy.ts` requirement during upgrade.
- `eslint.config.mjs` uses `FlatCompat` with `next/core-web-vitals` — verify with `eslint-config-next@16.5.3`.

### C. Vitest `3.2.7 -> 5.1.2`
- `vitest.config.ts` is minimal (`environment: "node"`, `globals: false`, `@` & `server-only` aliases).
- **Important script check:** `package.json` script `notifications:process` invokes `vite-node --config vitest.config.ts tests/db/process-notifications.ts`, which relies on transitive `vite-node@3.2.4` from `vitest@3.2.7`. Verify `vite-node` availability after upgrading Vitest.

## 3. Offline Execution Notice

Because `registry.npmjs.org` is unreachable from this sandbox, no packages were downloaded, no `package.json` / `package-lock.json` versions were fabricated, and no online post-upgrade `npm audit` could be run. Use `scripts/maintenance/prepare-dependency-remediation.ps1` in an internet-enabled PowerShell window.
