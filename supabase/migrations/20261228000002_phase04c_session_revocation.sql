-- ==============================================================================
-- Nexorium Ed Tech — Phase 04C: Account Suspension & Session Revocation
-- Migration: 20261228000002_phase04c_session_revocation.sql
--
-- Purpose:
--   Add nullable `session_revoked_at timestamptz` to `public.profiles` so
--   server-side authorization (`requireAuth`) permanently rejects pre-suspension
--   sessions even after an account is reactivated, requiring a fresh login.
--
-- Non-goals:
--   - Does not modify existing migrations, audit triggers, RLS policies, grants,
--     or historical data.
-- ==============================================================================

BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS session_revoked_at timestamptz;

COMMIT;
