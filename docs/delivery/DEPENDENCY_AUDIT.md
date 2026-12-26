# Dependency Audit Report (`DEP-AUDIT-1`)

**Date:** 2026-12-27  
**Node.js:** `v24.12.0` | **npm:** `11.6.2`  
**Status:** **EXTERNAL VERIFICATION REQUIRED** (sandbox has no outbound registry access)

## Sandbox Audit Output

Command executed: `npm audit --omit=dev --json`  
Result: **Exit 1** — `getaddrinfo ENOTFOUND registry.npmjs.org`.  
No packages were modified, no `--force` upgrade was run, and zero vulnerabilities are **NOT** claimed.

## Required Owner-Side Commands (Run Outside Sandbox)

```powershell
cd C:\Users\karti\OneDrive\Documents\Nexorium_Ed_Tech
npm audit --json > audit-full.json
npm audit --omit=dev --json > audit-prod.json
npm outdated --json > outdated.json
```

Review the 6 previously reported advisories (2 moderate, 2 high, 2 critical) and apply only minimal compatible patched releases. **Do NOT run `npm audit fix --force`.**
