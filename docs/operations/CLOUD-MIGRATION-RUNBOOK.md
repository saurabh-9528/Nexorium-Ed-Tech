# Cloud Migration Runbook (Future Execution — PowerShell 5.1)

**Status:** `PROPOSED — NOT YET EXECUTED AGAINST CLOUD`
*(Do NOT run against Supabase Cloud until explicitly approved by the project owner. Phase 08B performed no Supabase Cloud access or cloud database changes.)*

---

## Current Repository Migration State (2026-12-29)

- Local repository contains **29 forward-only migrations** in `supabase/migrations/`.
- Cloud database migrations 1–29 have been applied and verified by the project owner on Supabase Cloud (latest: `20261229000003` — search RPC security hardening: `SECURITY INVOKER`, pinned empty `search_path`, schema-qualified `pg_trgm`, `EXECUTE` restricted to `service_role`). No migrations are pending relative to the current cloud state. **This runbook performs no Supabase Cloud access**; cloud verification was performed manually by the project owner. Always verify with `npx supabase migration list` before planning further changes.

---

## Recommended Rollout Sequence

1. **Back up** the live Supabase Cloud database before any migration.
2. **Inspect** currently applied cloud migrations with `npx supabase migration list` (do not assume the count).
3. **Confirm migration 29 is applied** (it is forward-only; do not edit historical migrations). Apply only if `npx supabase migration list` shows it as still pending, after backup and explicit approval.
4. **Verify** schema, RLS policies, RPC grants/attributes, and existing certificate verification RPC.
5. **Configure** production environment variables and Supabase Auth redirect URLs (see [PRODUCTION-ENV-CHECKLIST.md](PRODUCTION-ENV-CHECKLIST.md)).
6. **Deploy** the new Next.js application code to Vercel staging first, run smoke checks, then promote to production.
7. **Do NOT run** any real AISHE bulk import or publish AISHE-derived directory data until written DoHE permission is archived (see `docs/compliance/`).

---

## Future Windows PowerShell 5.1 Commands (DO NOT RUN WITHOUT APPROVAL)

```powershell
# 1. Verify local repo has exactly 29 migrations
(Get-ChildItem "supabase\migrations\*.sql" | Measure-Object).Count

# 2. Check cloud migration status (requires authenticated Supabase CLI + linked project)
npx supabase migration list

# 3. Preview pending migrations without executing
npx supabase db push --dry-run

# 4. Apply pending forward-only migrations to the linked project (ONLY after backup and explicit approval)
npx supabase db push

# 5. Re-verify migration parity
npx supabase migration list
```

## Post-Migration Verification (Staging)

- Confirm `GET /api/v1/health` returns `200`.
- Confirm `public.search_colleges_ranked(text,text,text,text,text,text,text,text,boolean,integer,integer)` is `SECURITY INVOKER`, has `search_path=""`, and `EXECUTE` is granted only to `service_role` (not `PUBLIC`, `anon`, or `authenticated`).
- Confirm public certificate verification `/verify/<existing-code>` returns the valid name for non-anonymized accounts.
- Confirm `/dashboard/settings`, `/dashboard/admin/account-deletions`, and `/dashboard/admin/verifications` load without console/server errors.
- Confirm `auth.site_url` and `additional_redirect_urls` match the exact HTTPS production/staging origin.
