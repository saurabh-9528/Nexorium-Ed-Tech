-- ==============================================================================
-- Nexorium Ed Tech — Phase 04B: Account Lifecycle Integrity Foundation
-- Migration: 20261228000001_phase04b_account_integrity.sql
--
-- Purpose:
--   1. Replace contradictory `audit_logs.actor_id` ON DELETE SET NULL FK with
--      ON DELETE RESTRICT so append-only `trg_audit_logs_immutable` remains
--      100% enabled and profile deletion attempts fail cleanly with SQLSTATE
--      23503 (foreign_key_violation) instead of triggering a P0001 exception
--      on an internal SET NULL update.
--   2. Replace destructive `certificates.student_id` ON DELETE CASCADE FK with
--      ON DELETE RESTRICT so issued or revoked verifiable certificates can
--      never be silently destroyed through account or profile deletion.
--
-- Non-goals (deferred to later phases per approved policy):
--   - Does not implement deactivation, deletion requests, 30-day recovery,
--     anonymization, or email release workflows.
--   - Does not modify `trg_audit_logs_immutable` or any historical audit rows.
--   - Does not modify RLS policies, grants, existing UUIDs, or financial rows.
-- ==============================================================================

BEGIN;

-- 1. Historical audit actor integrity: ON DELETE SET NULL -> ON DELETE RESTRICT
ALTER TABLE public.audit_logs
  DROP CONSTRAINT IF EXISTS audit_logs_actor_id_fkey;

ALTER TABLE public.audit_logs
  ADD CONSTRAINT audit_logs_actor_id_fkey
  FOREIGN KEY (actor_id)
  REFERENCES public.profiles(id)
  ON DELETE RESTRICT;

-- 2. Certificate preservation: ON DELETE CASCADE -> ON DELETE RESTRICT
ALTER TABLE public.certificates
  DROP CONSTRAINT IF EXISTS certificates_student_id_fkey;

ALTER TABLE public.certificates
  ADD CONSTRAINT certificates_student_id_fkey
  FOREIGN KEY (student_id)
  REFERENCES public.profiles(id)
  ON DELETE RESTRICT;

-- 3. Confirm supporting FK indexes exist (no-op if already present)
CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id
  ON public.audit_logs(actor_id);

CREATE INDEX IF NOT EXISTS idx_certificates_student_id
  ON public.certificates(student_id);

COMMIT;
