# Dependency Rollback Guide — Batch 05-C1

1. Because `scripts/maintenance/prepare-dependency-remediation.ps1` runs strictly inside a temporary isolated copy (`%TEMP%\nexorium_dep_remediation_<timestamp>`), the original working directory is **never modified** unless you manually copy back `package.json`, `package-lock.json`, and any verified compatibility edits.
2. Before copying back into the primary workspace, back up `package.json` and `package-lock.json` to a folder outside the repository.
3. To roll back any local manual copy-back without touching unrelated uncommitted application code:
   - Restore only the backed-up `package.json` and `package-lock.json`.
   - Run `npm ci` to restore the exact previous `node_modules/`.
   - Re-run `npm run typecheck`, `npm run lint`, and `npm test`.
4. Never run `git reset --hard`, `git clean -fd`, `git restore .`, or `npm audit fix --force`.
