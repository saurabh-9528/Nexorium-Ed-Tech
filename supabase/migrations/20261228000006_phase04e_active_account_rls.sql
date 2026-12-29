-- ==============================================================================
-- Nexorium Ed Tech — Phase 04E Hardening: Block Direct PostgREST Updates for
-- Suspended / Deactivated / Anonymized Accounts
-- Migration: 20261228000006_phase04e_active_account_rls.sql
--
-- Purpose:
--   Prevent unexpired JWTs belonging to suspended, deactivated, or anonymized
--   accounts from mutating `public.profiles` or `public.student_profiles` via
--   direct PostgREST calls. `profiles_select_own` remains readable by `auth.uid()`
--   so server-side auth guards can inspect `account_status` and display accurate
--   account-state errors.
-- ==============================================================================

BEGIN;

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE
  USING (
    id = auth.uid()
    AND account_status = 'active'
    AND is_active = true
    AND anonymized_at IS NULL
  )
  WITH CHECK (
    id = auth.uid()
    AND account_status = 'active'
    AND is_active = true
    AND anonymized_at IS NULL
  );

DROP POLICY IF EXISTS student_profiles_update_own ON public.student_profiles;
CREATE POLICY student_profiles_update_own ON public.student_profiles
  FOR UPDATE
  USING (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.account_status = 'active'
        AND p.is_active = true
        AND p.anonymized_at IS NULL
    )
  )
  WITH CHECK (
    user_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.profiles p
      WHERE p.id = auth.uid()
        AND p.account_status = 'active'
        AND p.is_active = true
        AND p.anonymized_at IS NULL
    )
  );

COMMIT;
