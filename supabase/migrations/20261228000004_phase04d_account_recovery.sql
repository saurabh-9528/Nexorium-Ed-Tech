-- ==============================================================================
-- Nexorium Ed Tech — Phase 04D: Account Deactivation, Deletion Request & 30-Day Recovery
-- Migration: 20261228000004_phase04d_account_recovery.sql
--
-- Purpose:
--   1. Add nullable `deactivated_at timestamptz` to `public.profiles` so
--      voluntary user deactivation remains independent from administrator
--      suspension (`account_status = 'suspended'`).
--   2. Create `public.account_deletion_requests` with strict single-active-request
--      uniqueness, UTC 30*24h recovery deadline, lifecycle versioning, and
--      ON DELETE RESTRICT FK integrity.
--   3. Create `public.account_recovery_tokens` storing only SHA-256 token hashes
--      with short-lived expiration and single-use consumption tracking.
--   4. Enable RLS with service_role-only access on both tables.
-- ==============================================================================

BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS deactivated_at timestamptz;

CREATE TABLE IF NOT EXISTS public.account_deletion_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  status text NOT NULL DEFAULT 'pending_recovery' CHECK (
    status IN (
      'pending_recovery',
      'recovered',
      'awaiting_admin_review',
      'approved_deleted',
      'cancelled'
    )
  ),
  requested_at timestamptz NOT NULL DEFAULT now(),
  recovery_deadline timestamptz NOT NULL,
  cancelled_at timestamptz,
  recovered_at timestamptz,
  request_reason text,
  lifecycle_version integer NOT NULL DEFAULT 1 CHECK (lifecycle_version >= 1),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_deletion_deadline_after_request CHECK (recovery_deadline > requested_at)
);

-- Guarantee at most ONE active deletion request per user
CREATE UNIQUE INDEX IF NOT EXISTS uq_active_deletion_request_per_user
  ON public.account_deletion_requests(user_id)
  WHERE status IN ('pending_recovery', 'awaiting_admin_review');

CREATE INDEX IF NOT EXISTS idx_account_deletion_requests_user_id
  ON public.account_deletion_requests(user_id, created_at DESC);

CREATE INDEX IF NOT EXISTS idx_account_deletion_requests_deadline
  ON public.account_deletion_requests(status, recovery_deadline)
  WHERE status = 'pending_recovery';

DROP TRIGGER IF EXISTS trg_account_deletion_requests_updated_at ON public.account_deletion_requests;
CREATE TRIGGER trg_account_deletion_requests_updated_at
  BEFORE UPDATE ON public.account_deletion_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.account_recovery_tokens (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  request_id uuid NOT NULL REFERENCES public.account_deletion_requests(id) ON DELETE CASCADE,
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  token_hash text NOT NULL UNIQUE,
  expires_at timestamptz NOT NULL,
  consumed_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_account_recovery_tokens_request_id
  ON public.account_recovery_tokens(request_id);

ALTER TABLE public.account_deletion_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.account_recovery_tokens ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON TABLE public.account_deletion_requests FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.account_recovery_tokens FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.account_deletion_requests TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.account_recovery_tokens TO service_role;

COMMIT;
