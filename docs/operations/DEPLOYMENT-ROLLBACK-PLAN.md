# Deployment Rollback Plan

**Date:** `2026-12-29`

---

## 1. Application Rollback (Fast — < 2 minutes)
Because migrations `17`–`26` are **strictly additive / forward-compatible** (nullable columns, new lifecycle tables, stricter `UPDATE` RLS on suspended accounts, non-destructive `ON DELETE RESTRICT`), **rolling back the Vercel deployment to the previous commit does NOT require reversing the database schema**.

- Use Vercel Dashboard → Deployments → select previous verified deployment → **Promote to Production**.

## 2. Database Rollback Strategy (Do NOT Restore Destructive Cascades)
- **Preferred:** Forward-fix migration if a minor policy or index issue appears.
- **Last Resort:** Restore the pre-migration Supabase Cloud backup snapshot taken before `supabase db push`.
- **Never:**
  - Do **not** restore `ON DELETE SET NULL` on `audit_logs.actor_id` (conflicts with append-only trigger).
  - Do **not** restore `ON DELETE CASCADE` on `certificates` (risks silent loss of issued credentials).
  - Do **not** disable `prevent_audit_log_mutation()`.

## 3. Feature-Level Containment
- If account-deletion processing fails mid-flight, original email remains locked in `auth.users` until durable completion; retry safely from `/dashboard/admin/account-deletions/[requestId]`.
- If college addition approval races occur, atomic `WHERE status = 'pending'` guards return `422` without creating duplicates.
