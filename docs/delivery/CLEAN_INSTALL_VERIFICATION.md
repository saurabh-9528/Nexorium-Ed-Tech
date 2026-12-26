# Clean Install & Portability Verification

**Date:** 2026-12-27  
**Environment:** Windows PowerShell 5.1, Node.js `v24.12.0`, npm `11.6.2`

---

## 1. Portability Scan

- Searched `src/` and `tests/` for hardcoded developer paths (`C:\Users\karti`, `OneDrive\Documents`): **0 matches found**.
- Repository-local `.env` / `.env.local` files are excluded from source handover and documented via `.env.example`.
- GitHub Actions workflow `.github/workflows/ci.yml` uses portable Linux (`ubuntu-latest`) commands rather than Windows PowerShell scripts.

## 2. Clean-Install Status (Offline Sandbox Limitation)

- An isolated clean-room `npm ci` against `registry.npmjs.org` could not download packages inside the offline sandbox (`getaddrinfo ENOTFOUND registry.npmjs.org`).
- Primary workspace `node_modules/` was preserved intact and verified against `typecheck`, `lint`, `npm test`, `npm run build`, and `npm run test:e2e`.

## 3. Exact Owner-Side Clean-Install Verification Commands

Run in PowerShell from a fresh clone or copy of the repository (outside the original folder):

```powershell
# 1. Clean install from lockfile
npm ci

# 2. Verify dependency audit (do NOT run npm audit fix --force)
npm audit --omit=dev --json > audit-prod.json
npm audit --json > audit-all.json

# 3. Run local quality gates
npm run typecheck
npm run lint
npm test
npm run build
npm run typecheck

# 4. Run Playwright E2E
npm run test:e2e -- --workers=2
```
