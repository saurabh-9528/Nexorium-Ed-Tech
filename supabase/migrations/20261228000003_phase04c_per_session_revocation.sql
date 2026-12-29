-- ==============================================================================
-- Nexorium Ed Tech — Phase 04C (Hardening): Per-Session Revocation Lookup
-- Migration: 20261228000003_phase04c_per_session_revocation.sql
--
-- Purpose:
--   Provide a strictly service_role-only read helper returning the immutable
--   `auth.sessions.created_at` timestamp for an individual `(session_id, user_id)`
--   pair. This ensures revocation checks are bound to the SPECIFIC session
--   rather than the user-wide `auth.users.last_sign_in_at`, so a fresh login
--   on Device C after reactivation can NEVER re-enable pre-suspension sessions
--   on Device A or Device B.
-- ==============================================================================

BEGIN;

CREATE OR REPLACE FUNCTION public.get_auth_session_created_at(
  p_session_id uuid,
  p_user_id uuid
)
RETURNS timestamptz
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = auth, pg_temp
AS $$
DECLARE
  v_created_at timestamptz;
BEGIN
  IF to_regclass('auth.sessions') IS NULL THEN
    RETURN NULL;
  END IF;

  EXECUTE 'SELECT s.created_at FROM auth.sessions s WHERE s.id = $1 AND s.user_id = $2 LIMIT 1'
    INTO v_created_at
    USING p_session_id, p_user_id;

  RETURN v_created_at;
END;
$$;

REVOKE ALL ON FUNCTION public.get_auth_session_created_at(uuid, uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_auth_session_created_at(uuid, uuid) TO service_role;

COMMIT;
