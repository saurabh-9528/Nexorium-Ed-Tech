# GitHub Release Checklist & Staging Manifest (Phase 08B)

**Date:** `2026-12-29`
**Branch:** `staging/nexorium-v1`
**Base commit:** `0136d58`
**Remote:** `https://github.com/saurabh-9528/Nexorium-Ed-Tech.git`
**Status:** Manifest and commands are **prepared only — NOT executed**. No `git add`, `commit`, or `push` was run in Phase 08B.
**Final verdict:** **READY WITH CONDITIONS** — see [PHASE-08B-FINAL-CODE-REVIEW.md](../qa/PHASE-08B-FINAL-CODE-REVIEW.md) and [PHASE-08B-SECURITY-REVIEW.md](../qa/PHASE-08B-SECURITY-REVIEW.md).

> **Do not push or deploy from this checklist until:** (1) cloud DB migrations 1–29 are applied and owner-verified on Supabase Cloud (backup taken; verified manually by the project owner — no further migration action required from this release), (2) [PRODUCTION-ENV-CHECKLIST.md](PRODUCTION-ENV-CHECKLIST.md) items are completed for the target environment, (3) external integrations are validated on staging, and (4) real AISHE data import/publication remains blocked until written DoHE permission is archived.
>
> **Deployment status:** Owner-verified cloud migrations do **not** constitute deployment of the latest application code. The application code on `staging/nexorium-v1` is **not yet deployed** to staging or production; deployment remains a separate pending step.

---

## 1. Staging Manifest Summary (at Phase 08B handoff)

| Category | Count | Notes |
|---|---:|---|
| Tracked modified files | **94** | 36 non-PNG code/config/test files + **57 automatically modified historical QA PNG screenshots** (preserved; under `docs/delivery/evidence` and `docs/remediation/`) + **1 Phase 08C doc update** (`docs/delivery/OUTSTANDING_REQUIREMENTS.md`: migrations 1–29 owner-verified; AISHE publication pending). |
| Untracked non-ignored files | **279** | Includes this checklist, Phase 08B reviews, corrected Phase 07 docs, 4 new Phase 07 screenshots, existing QA evidence (`docs/qa`, `docs/qa-remediation`), 13 migrations, AISHE importer scripts, and account-lifecycle/search tests. |
| **Total unique files to stage** | **373** | Verified zero unassigned files against the groups below. |
| Ignored files (never stage) | — | `.env.local`, `debug.log`, `.next/`, `node_modules/`, `test-results/`, `playwright-report/`, `tsconfig.tsbuildinfo`, `supabase/.temp/`, `.sql`/data dumps, backups, AISHE datasets, local scripts, `benchmark-*.mjs`, auth state. Verified ignored with `git check-ignore -v`. |
| Tracked env files | 1 | Only safe `.env.example` with placeholders. |
| `npm audit` | 0 | 0 vulnerabilities (info/low/moderate/high/critical). |
| Secret scan | Clean | 902 eligible files scanned at Phase 08B: no high-confidence secret patterns and no JWT-like tokens. Re-run before pushing (Section 5). |

### 1.1 Commit Groups

| Group | Suggested commit message | Files | Contents |
|---|---|---:|---|
| G1 — Repo/env config | `chore(repo): harden gitignore and document Mailpit env` | 2 | `.gitignore`, `.env.example` |
| G2 — Forward-only migrations | `feat(db): add institution, account-lifecycle and search migrations (03-29)` | 13 | New migrations under `supabase/migrations/` (see 1.2) |
| G3 — Account lifecycle, auth, privacy | `feat(account): add lifecycle recovery, integrity and document privacy hardening` | 51 | `src/modules/account-lifecycle/`, `src/modules/auth/`, `src/modules/users/`, admin/users workspace, account deletion/recovery API routes & pages, storage signed-URL routes, `env.ts`, `file-validation.ts`, related unit/DB/E2E tests |
| G4 — Colleges/search/AISHE tooling | `feat(colleges): add institution search, onboarding and AISHE importer tooling` | 29 | `package.json` (AISHE scripts), `src/modules/colleges/`, `src/modules/students/`, `scripts/aishe/` (9 files), `scripts/qa/phase07-college-search-verify.mjs`, new search/evidence E2E specs |
| G5 — Docs & QA evidence | `docs(qa): finalize Phase 08B reviews, operations runbooks and QA evidence` | 274 | All new/updated `docs/` including Phase 08B code/security reviews, Phase 07 corrections, production env checklist, cloud/search/AISHE/deployment runbooks, compliance docs, `docs/qa/final/`, `docs/qa-remediation/`, all new/auto-updated QA screenshots, and the Phase 08C `docs/delivery/OUTSTANDING_REQUIREMENTS.md` update |
| **Total** | | **373** | |

### 1.2 New Migrations (13 files, all forward-only)

- `supabase/migrations/20261227000003_phase03_institution_schema_upgrade.sql`
- `supabase/migrations/20261227000004_phase03b_student_standalone_compat.sql`
- `supabase/migrations/20261227000005_phase03c_colleges_column_acl.sql`
- `supabase/migrations/20261227000006_phase04_aishe_import_history.sql`
- `supabase/migrations/20261228000001_phase04b_account_integrity.sql`
- `supabase/migrations/20261228000002_phase04c_session_revocation.sql`
- `supabase/migrations/20261228000003_phase04c_per_session_revocation.sql`
- `supabase/migrations/20261228000004_phase04d_account_recovery.sql`
- `supabase/migrations/20261228000005_phase04e_account_anonymization.sql`
- `supabase/migrations/20261228000006_phase04e_active_account_rls.sql`
- `supabase/migrations/20261229000001_phase07_advanced_college_search.sql`
- `supabase/migrations/20261229000002_phase07b_search_fast_path.sql`
- `supabase/migrations/20261229000003_phase07c_search_security_hardening.sql`

Total migrations in repo: **29**. Cloud database migrations 1–29 have been applied and verified by the project owner on Supabase Cloud (latest: `20261229000003_phase07c_search_security_hardening.sql`; `search_colleges_ranked` is `SECURITY INVOKER` with pinned empty `search_path`, `EXECUTE` restricted to `service_role`). Cloud state was not accessed during Phase 08B/08C — verification was performed manually by the project owner. No migrations are pending relative to the current cloud state. Application code deployment remains separate and is not claimed as deployed.

### 1.3 Notable New/Modified Paths by Group

- **G1:** `.gitignore` (local Supabase metadata, credential env files, backups/dumps, AISHE data, local scripts, benchmark artifacts, node_modules/.next, Playwright temp reports, auth state, debug logs; preserves safe env examples), `.env.example` (adds `LOCAL_MAILPIT_HTTP_URL` dev-only note).
- **G3 highlights:** `src/modules/account-lifecycle/**` (15 files), account API routes (`src/app/api/v1/account/deletion/*`, `src/app/api/v1/admin/account-deletions/**`), pages (`recover-account`, `dashboard/settings`, `dashboard/admin/account-deletions/**`), auth callback redirect helper/tests, `src/modules/auth/` guard/callback changes, `src/modules/users/` active-super-admin invariant, `src/shared/lib/env.ts` Mailpit prod guard, `src/shared/lib/file-validation.ts`, storage signed-URL routes (`Cache-Control: no-store`), `src/tests/regression/p05c04b-account-integrity.db.test.ts`, `tests/e2e/account-lifecycle-ui.spec.ts`, `tests/e2e/hydration-monitoring.spec.ts`.
- **G4 highlights:** `src/modules/colleges/` (public projection split, RPC/fallback hardening, search UI, AISHE importer tests), `src/modules/students/` (onboarding wizard debounced/keyboard/abort-safe search, standalone compatibility), `scripts/aishe/` (9 TypeScript files; **no raw AISHE datasets**), `scripts/qa/phase07-college-search-verify.mjs` (synthetic matrix + benchmark), `tests/e2e/advanced-college-search.spec.ts`, `tests/e2e/phase07-search-evidence.spec.ts`.
- **G5 highlights:** `docs/qa/PHASE-08B-FINAL-CODE-REVIEW.md`, `docs/qa/PHASE-08B-SECURITY-REVIEW.md`, rewritten `docs/qa/PHASE-07-ADVANCED-COLLEGE-SEARCH.md`, `docs/operations/PRODUCTION-ENV-CHECKLIST.md`, `CLOUD-MIGRATION-RUNBOOK.md`, `COLLEGE-SEARCH-RUNBOOK.md`, `docs/operations/GITHUB-RELEASE-CHECKLIST.md` (this file), `docs/compliance/AISHE-*`, `docs/qa/final/**` (36 files), `docs/qa-remediation/**` (64 files), `docs/qa/screenshots/phase-07-advanced-search/**` (4 new synthetic PNGs), existing new QA screenshots under `docs/qa/screenshots/account-lifecycle/**` (32) and `docs/qa/screenshots/college-onboarding/**` (40), plus 57 auto-updated historical QA PNGs under `docs/delivery/evidence/**` and `docs/remediation/**`.

---

## 2. Preflight — Windows PowerShell 5.1 (DO NOT RUN UNLESS AUTHORIZED)

Run from the repository root. PowerShell 5.1 syntax only.

```powershell
# 0. Open repo root (replace with your local checkout path)
Set-Location "C:\path\to\Nexorium_Ed_Tech"

# 1. Confirm branch, base commit, and Git identity
git branch --show-current          # expected: staging/nexorium-v1
git rev-parse --short HEAD         # expected: 0136d58
git config user.name
git config user.email
git remote -v                      # expected origin: https://github.com/saurabh-9528/Nexorium-Ed-Tech.git

# 2. Confirm working tree matches Phase 08C release manifest (expect 94 modified, 279 untracked)
git diff --name-only | Measure-Object
git ls-files --others --exclude-standard | Measure-Object

# 3. Confirm 29 migrations exist locally
(Get-ChildItem "supabase\migrations\*.sql" | Measure-Object).Count

# 4. Confirm ignored/sensitive local artifacts are NOT eligible for staging
git check-ignore -v .env.local debug.log .next node_modules test-results playwright-report tsconfig.tsbuildinfo "supabase\.temp"

# 5. Confirm only safe .env.example is tracked/stageable among env files
git ls-files --cached --others --exclude-standard | Select-String -Pattern '(^|/)\.env'
```

Expected: only `.env.example` (and possibly its nested example patterns, if any) appears; no `.env.local` or credential files.

---

## 3. Staging Commands by Commit Group — PowerShell 5.1 (DO NOT RUN UNLESS AUTHORIZED)

> Perform each group, verify the staged list, then commit before staging the next group. Never use `git add .` or `git add -A`. Never copy secrets into commit messages or docs.

### 3.1 Shared safe-staging guard (paste once per PowerShell session)

```powershell
function Test-StagedSafety {
  $staged = @(git diff --cached --name-only)
  $bad = @($staged | Where-Object {
    $_ -ne ".env.example" -and (
      $_ -match '(^|/)\.env($|\.)' -or
      $_ -match '\.(pem|key|p12|pfx|dump|bak|sql\.gz|xlsx|xls)$' -or
      $_ -match '^(supabase/\.temp/|node_modules/|\.next/|test-results/|playwright-report/)' -or
      $_ -match '(^|/)debug\.log$'
    )
  })
  if ($bad.Count -gt 0) {
    throw ("FORBIDDEN STAGED FILES:`n" + ($bad -join "`n"))
  }
  Write-Output ("Staged file name scan OK (" + $staged.Count + " files)")
  git diff --cached --stat
}
```

### 3.2 G1 — Repository/env config (2 files)

```powershell
git add -- .gitignore .env.example
Test-StagedSafety
git commit -m "chore(repo): harden gitignore and document Mailpit env"
```

### 3.3 G2 — Forward-only migrations (13 files)

```powershell
git add -- supabase/migrations
Test-StagedSafety
git commit -m "feat(db): add institution, account-lifecycle and search migrations (03-29)"
```

### 3.4 G3 — Account lifecycle, auth, document privacy (51 files)

```powershell
$group3Paths = @(
  "src/modules/account-lifecycle",
  "src/modules/auth",
  "src/modules/users",
  "src/modules/admin/components/AdminUsersWorkspace.tsx",
  "src/app/api/v1/account",
  "src/app/api/v1/admin/account-deletions",
  "src/app/api/v1/admin/students",
  "src/app/api/v1/partner/applications",
  "src/app/api/v1/students/me/verification-doc",
  "src/app/(auth)/auth/callback/route.ts",
  "src/app/(auth)/recover-account",
  "src/app/(dashboard)/layout.tsx",
  "src/app/(dashboard)/dashboard/settings",
  "src/app/(dashboard)/dashboard/admin/account-deletions",
  "src/shared/components/DashboardMobileNav.tsx",
  "src/shared/lib/env.ts",
  "src/shared/lib/file-validation.ts",
  "src/shared/lib/__tests__/file-validation.test.ts",
  "src/tests/regression/p05c04b-account-integrity.db.test.ts",
  "tests/e2e/account-lifecycle-ui.spec.ts",
  "tests/e2e/hydration-monitoring.spec.ts"
)
git add -- $group3Paths
Test-StagedSafety
git commit -m "feat(account): add lifecycle recovery, integrity and document privacy hardening"
```

### 3.5 G4 — Colleges search, onboarding, AISHE tooling (29 files)

```powershell
$group4Paths = @(
  "package.json",
  "scripts/aishe",
  "scripts/qa",
  "src/modules/colleges",
  "src/modules/students",
  "tests/e2e/advanced-college-search.spec.ts",
  "tests/e2e/phase07-search-evidence.spec.ts"
)
git add -- $group4Paths
Test-StagedSafety
git commit -m "feat(colleges): add institution search, onboarding and AISHE importer tooling"
```

### 3.6 G5 — Documentation & QA evidence (273 files)

```powershell
# Stages all docs (including auto-updated historical QA PNGs, new QA evidence,
# Phase 07 screenshots, operations runbooks and this checklist)
git add -- docs
Test-StagedSafety
git commit -m "docs(qa): finalize Phase 08B reviews, operations runbooks and QA evidence"
```

---

## 4. Post-Commit Verification — PowerShell 5.1 (Do NOT Push Automatically)

```powershell
git status --short
git log --oneline -6
git show --stat --oneline HEAD
git diff 0136d58..HEAD --stat
```

Expected:
- `git status --short` shows no unstaged/untracked non-ignored files (ignored local artifacts may remain on disk).
- 5 new commits on `staging/nexorium-v1` (G1–G5) above `0136d58`.
- No file under `.env*` other than safe examples was committed.

Optional final secret/credential check before pushing (run only when ready):

```powershell
# Re-check commit contents for env/credential/key-like filenames
git diff --name-only 0136d58..HEAD | Select-String -Pattern '(^|/)\.env($|\.)|\.(pem|key|p12|pfx|dump|bak|sql\.gz|xlsx|xls)$|debug\.log'

# Confirm no AISHE raw spreadsheets or backups were committed
git ls-files | Select-String -Pattern '\.(xlsx|xls|dump|bak|sql\.gz)$|aishe-data/|scripts/aishe/data/'
```

Both commands should print nothing. Then (only after explicit approval) push the staging branch:

```powershell
# DO NOT RUN until GitHub staging release is authorized
git push -u origin staging/nexorium-v1
```

---

## 5. Pre-Push Release Gates

Before pushing or opening a PR:

- [ ] Confirm no real secrets are in staged/committed files; `.env.local` was never read or staged; `.env.example` contains placeholders only.
- [ ] Confirm raw/processed AISHE data and backups are not tracked (`*.xlsx`, `*.xls`, `*.dump`, `*.bak`, `aishe-data/`, etc.).
- [ ] Re-run local regression if any file changed since Phase 08B evidence: `npm run typecheck`, `npm run lint`, `npm run fixtures:hls:verify`, `npm test`, `npm run build`, `npm run test:e2e -- --workers=2`.
- [ ] Run fresh `npm ci` in a clean clone/CI (local `node_modules` has two extraneous untracked packages from an earlier offline install; not committed).
- [ ] Verify CI on the PR (`.github/workflows/ci.yml` push triggers currently cover `main` and `feat/nexorium-platform-v1`; open a PR or adjust triggers for `staging/nexorium-v1`).
- [ ] Confirm cloud migration parity with `npx supabase migration list` before applying migration 29 (do not assume cloud count; migrations 1–28 already applied by project owner).
- [ ] Complete [PRODUCTION-ENV-CHECKLIST.md](PRODUCTION-ENV-CHECKLIST.md) for the target environment (Mailpit unset in production, Resend/Upstash/Razorpay/Mux/CRON/PROXY/Supabase/Auth/storage verified).
- [ ] Validate Supabase Auth ban/unban/anonymize, session revocation/RLS, Storage signed URLs, Razorpay test webhook/checkout, Mux signed HLS, Resend delivery, and notification worker on staging.
- [ ] Validate CSP Report-Only reports and plan enforcement; add public-search rate limiting and `page` cap follow-ups.
- [ ] Confirm written AISHE/DoHE permission is archived **before** any real AISHE import/publication. Until then, keep the directory empty and use Path C (College Not Listed) onboarding.

---

## 6. Release Manifest Summary

| Metric | Value | Notes |
|---|---|---|
| Exact approved file count | **373** | 94 tracked modified + 279 untracked non-ignored |
| Excluded file count | **0** | No files matching exclusion criteria (credentials, AISHE datasets, DB backups, temp files) found outside `.gitignore` |
| Total release size | **~11.30 MB** | Tracked + untracked non-ignored files; largest file `package-lock.json` (~0.28 MB) |
| Tracked modified files | **94** | 36 non-PNG code/config/test + 57 historical QA PNG screenshots (preserved) + 1 Phase 08C doc update (`docs/delivery/OUTSTANDING_REQUIREMENTS.md`) |
| Untracked non-ignored files | **279** | Docs, migrations, tests, scripts, QA evidence |

### 6.1 Excluded from Release (Already Gitignored — Not Staged)

| Category | Examples | Status |
|---|---|---|
| Credentials | `.env.local`, `debug.log` | Gitignored, never staged |
| AISHE datasets | `*.xlsx`, `*.xls`, `aishe-data/`, `institutions_*.csv` | None found in working tree |
| Database backups | `*.dump`, `*.bak`, `*.sql.gz` | None found in working tree |
| Generated artifacts | `.next/`, `node_modules/`, `test-results/`, `playwright-report/`, `tsconfig.tsbuildinfo` | Gitignored |
| Local Supabase metadata | `supabase/.temp/` | Gitignored |

### 6.2 Newly Introduced Environment Variables

| Variable | Purpose | Required in Production? | Notes |
|---|---|---|---|
| `LOCAL_MAILPIT_HTTP_URL` | Dev-only local Mailpit endpoint for recovery email testing | **No** — must be unset | Code ignores it when `NODE_ENV=production`; only loopback URLs accepted |
| `UPSTASH_REDIS_REST_URL` | Upstash Redis for distributed rate limiting | **Yes** for shared rate limits | Falls back to in-memory limiter when unset (not shared across instances) |
| `UPSTASH_REDIS_REST_TOKEN` | Upstash Redis auth token | **Yes** for shared rate limits | Paired with URL above |
| `RESEND_API_KEY` | Resend transactional email delivery | **Yes** | Required for production email; Mailpit disabled in prod |
| `EMAIL_FROM_ADDRESS` | Sender address for outbound email | **Yes** | Defaults to `noreply@nexorium.example.com` |
| `RESEND_FROM_EMAIL` | Legacy alias for `EMAIL_FROM_ADDRESS` | No | Leave unset when using `EMAIL_FROM_ADDRESS` |
| `MUX_SIGNING_KEY_ID` | Mux signed playback URL signing key ID | **Yes** if protected video enabled | Server-only |
| `MUX_SIGNING_PRIVATE_KEY` | Mux signing private key (PEM or base64) | **Yes** if protected video enabled | Server-only |
| `CRON_SECRET` | Notification worker cron bearer secret | **Yes** | Must match `^\S{16,256}$` |
| `TRUSTED_PROXY_PROVIDER` | Proxy trust boundary for client IP extraction | **Yes** on Vercel | Set to `vercel` on Vercel; `none` by default |
| `TRUSTED_PROXY_HOPS` | Trusted hops when using `reverse_proxy` | No | Defaults to `1` |

### 6.3 Remaining Production Configuration Requirements

| Requirement | Source | Status |
|---|---|---|
| Supabase URL + anon + service-role keys | `PRODUCTION-ENV-CHECKLIST.md` | Not configured locally |
| `TRUSTED_PROXY_PROVIDER=vercel` on Vercel | `PRODUCTION-ENV-CHECKLIST.md` | Not configured locally |
| Live Razorpay keys + webhook secret | `PRODUCTION-ENV-CHECKLIST.md` | Not configured locally |
| Resend key + verified sender domain | `PRODUCTION-ENV-CHECKLIST.md` | Not configured locally |
| Mux signing key (if protected video) | `PRODUCTION-ENV-CHECKLIST.md` | Not configured locally |
| Strong `CRON_SECRET` | `PRODUCTION-ENV-CHECKLIST.md` | Not configured locally |
| Auth `site_url` + redirect allowlist | `PRODUCTION-ENV-CHECKLIST.md` | Not configured locally |
| Require email confirmation | `PRODUCTION-ENV-CHECKLIST.md` | Not configured locally |
| All 3 private storage buckets + policies | `PRODUCTION-ENV-CHECKLIST.md` | Not configured locally |
| CSP enforced (not just Report-Only) | Security review Section 6 | Report-Only only; enforcement pending |
| Public `/api/v1/colleges` rate limiting | Security review Section 6 | Route-level rate limit not yet added |
| `page` upper bound cap | Security review Section 6 | `page` has no upper bound (schema caps at 1000) |
| Upstash for shared rate limits | Security review Section 6 | In-memory fallback only locally |

---

## 7. Exact PowerShell Staging Commands (DO NOT RUN UNLESS AUTHORIZED)

Run from the repository root. PowerShell 5.1 syntax only.

```powershell
# 0. Open repo root (replace with your local checkout path)
Set-Location "C:\path\to\Nexorium_Ed_Tech"

# 1. Confirm branch, base commit, and Git identity
git branch --show-current          # expected: staging/nexorium-v1
git rev-parse --short HEAD         # expected: 0136d58
git config user.name
git config user.email
git remote -v                      # expected origin: https://github.com/saurabh-9528/Nexorium-Ed-Tech.git

# 2. Confirm working tree matches Phase 08C release manifest (expect 94 modified, 279 untracked)
git diff --name-only | Measure-Object          # expected 93
git ls-files --others --exclude-standard | Measure-Object   # expected 279

# 3. Confirm 29 migrations exist locally
(Get-ChildItem "supabase\migrations\*.sql" | Measure-Object).Count

# 4. Confirm ignored/sensitive local artifacts are NOT eligible for staging
git check-ignore -v .env.local debug.log .next node_modules test-results playwright-report tsconfig.tsbuildinfo "supabase\.temp"

# 5. Confirm only safe .env.example is tracked/stageable among env files
git ls-files --cached --others --exclude-standard | Select-String -Pattern '(^|/)\.env'
```

Expected: only `.env.example` (and possibly its nested example patterns, if any) appears; no `.env.local` or credential files.

---

## 7.1 Staging Commands by Commit Group — PowerShell 5.1 (DO NOT RUN UNLESS AUTHORIZED)

> Perform each group, verify the staged list, then commit before staging the next group. Never use `git add .` or `git add -A`. Never copy secrets into commit messages or docs.

### 7.1.1 Shared safe-staging guard (paste once per PowerShell session)

```powershell
function Test-StagedSafety {
  $staged = @(git diff --cached --name-only)
  $bad = @($staged | Where-Object {
    $_ -ne ".env.example" -and (
      $_ -match '(^|/)\.env($|\.)' -or
      $_ -match '\.(pem|key|p12|pfx|dump|bak|sql\.gz|xlsx|xls)$' -or
      $_ -match '^(supabase/\.temp/|node_modules/|\.next/|test-results/|playwright-report/)' -or
      $_ -match '(^|/)debug\.log$'
    )
  })
  if ($bad.Count -gt 0) {
    throw ("FORBIDDEN STAGED FILES:`n" + ($bad -join "`n"))
  }
  Write-Output ("Staged file name scan OK (" + $staged.Count + " files)")
  git diff --cached --stat
}
```

### 7.1.2 G1 — Repository/env config (2 files)

```powershell
git add -- .gitignore .env.example
Test-StagedSafety
git commit -m "chore(repo): harden gitignore and document Mailpit env"
```

### 7.1.3 G2 — Forward-only migrations (13 files)

```powershell
git add -- supabase/migrations
Test-StagedSafety
git commit -m "feat(db): add institution, account-lifecycle and search migrations (03-29)"
```

### 7.1.4 G3 — Account lifecycle, auth, document privacy (51 files)

```powershell
$group3Paths = @(
  "src/modules/account-lifecycle",
  "src/modules/auth",
  "src/modules/users",
  "src/modules/admin/components/AdminUsersWorkspace.tsx",
  "src/app/api/v1/account",
  "src/app/api/v1/admin/account-deletions",
  "src/app/api/v1/admin/students",
  "src/app/api/v1/partner/applications",
  "src/app/api/v1/students/me/verification-doc",
  "src/app/(auth)/auth/callback/route.ts",
  "src/app/(auth)/recover-account",
  "src/app/(dashboard)/layout.tsx",
  "src/app/(dashboard)/dashboard/settings",
  "src/app/(dashboard)/dashboard/admin/account-deletions",
  "src/shared/components/DashboardMobileNav.tsx",
  "src/shared/lib/env.ts",
  "src/shared/lib/file-validation.ts",
  "src/shared/lib/__tests__/file-validation.test.ts",
  "src/tests/regression/p05c04b-account-integrity.db.test.ts",
  "tests/e2e/account-lifecycle-ui.spec.ts",
  "tests/e2e/hydration-monitoring.spec.ts"
)
git add -- $group3Paths
Test-StagedSafety
git commit -m "feat(account): add lifecycle recovery, integrity and document privacy hardening"
```

### 7.1.5 G4 — Colleges search, onboarding, AISHE tooling (29 files)

```powershell
$group4Paths = @(
  "package.json",
  "scripts/aishe",
  "scripts/qa",
  "src/modules/colleges",
  "src/modules/students",
  "tests/e2e/advanced-college-search.spec.ts",
  "tests/e2e/phase07-search-evidence.spec.ts"
)
git add -- $group4Paths
Test-StagedSafety
git commit -m "feat(colleges): add institution search, onboarding and AISHE importer tooling"
```

### 7.1.6 G5 — Documentation & QA evidence (273 files)

```powershell
# Stages all docs (including auto-updated historical QA PNGs, new QA evidence,
# Phase 07 screenshots, operations runbooks and this checklist)
git add -- docs
Test-StagedSafety
git commit -m "docs(qa): finalize Phase 08B reviews, operations runbooks and QA evidence"
```

---

## 8. Post-Commit Verification — PowerShell 5.1 (Do NOT Push Automatically)

```powershell
git status --short
git log --oneline -6
git show --stat --oneline HEAD
git diff 0136d58..HEAD --stat
```

Expected:
- `git status --short` shows no unstaged/untracked non-ignored files (ignored local artifacts may remain on disk).
- 5 new commits on `staging/nexorium-v1` (G1–G5) above `0136d58`.
- No file under `.env*` other than safe examples was committed.

Optional final secret/credential check before pushing (run only when ready):

```powershell
# Re-check commit contents for env/credential/key-like filenames
git diff --name-only 0136d58..HEAD | Select-String -Pattern '(^|/)\.env($|\.)|\.(pem|key|p12|pfx|dump|bak|sql\.gz|xlsx|xls)$|debug\.log'

# Confirm no AISHE raw spreadsheets or backups were committed
git ls-files | Select-String -Pattern '\.(xlsx|xls|dump|bak|sql\.gz)$|aishe-data/|scripts/aishe/data/'
```

Both commands should print nothing. Then (only after explicit approval) push the staging branch:

```powershell
# DO NOT RUN until GitHub staging release is authorized
git push -u origin staging/nexorium-v1
```

---

## 9. Rollback / Safety Notes

- Do **not** rewrite history or edit historical migrations; migration 29 is forward-only.
- If a wrong file is staged, unstage with `git restore --staged <path>` (do not use destructive reset/clean on user changes or QA evidence).
- Preserve all user changes and auto-modified historical QA screenshots (57 PNGs); they are intentionally included in G5.
- If cloud migration or deployment fails, follow [CLOUD-MIGRATION-RUNBOOK.md](CLOUD-MIGRATION-RUNBOOK.md) and [DEPLOYMENT-ROLLBACK-PLAN.md](DEPLOYMENT-ROLLBACK-PLAN.md); do not attempt cloud changes without backup and explicit approval.
