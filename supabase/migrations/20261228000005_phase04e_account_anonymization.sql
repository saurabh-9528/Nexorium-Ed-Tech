-- ==============================================================================
-- Nexorium Ed Tech — Phase 04E: Account Deletion Approval & Anonymization
-- Migration: 20261228000005_phase04e_account_anonymization.sql
--
-- Purpose:
--   1. Add nullable `anonymized_at timestamptz` to `public.profiles`.
--   2. Extend `public.account_deletion_requests` with admin approval/rejection
--      fields and durable, resumable processing state columns.
--   3. Update `public.verify_certificate_public` so anonymized profiles return
--      'Deleted Account' instead of original personal names while preserving
--      certificate authenticity, UUID, verification code, status, and dates.
-- ==============================================================================

BEGIN;

ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS anonymized_at timestamptz;

ALTER TABLE public.account_deletion_requests
  ADD COLUMN IF NOT EXISTS admin_decision_by uuid REFERENCES public.profiles(id) ON DELETE RESTRICT,
  ADD COLUMN IF NOT EXISTS admin_decision_at timestamptz,
  ADD COLUMN IF NOT EXISTS rejection_reason text,
  ADD COLUMN IF NOT EXISTS processing_status text NOT NULL DEFAULT 'none'
    CHECK (processing_status IN ('none', 'processing', 'completed', 'failed')),
  ADD COLUMN IF NOT EXISTS processing_started_at timestamptz,
  ADD COLUMN IF NOT EXISTS processing_completed_at timestamptz,
  ADD COLUMN IF NOT EXISTS processing_error text,
  ADD COLUMN IF NOT EXISTS processing_attempts integer NOT NULL DEFAULT 0
    CHECK (processing_attempts >= 0),
  ADD COLUMN IF NOT EXISTS storage_cleaned_at timestamptz,
  ADD COLUMN IF NOT EXISTS auth_anonymized_at timestamptz,
  ADD COLUMN IF NOT EXISTS email_released_at timestamptz;

ALTER TABLE public.account_deletion_requests
  DROP CONSTRAINT IF EXISTS account_deletion_requests_status_check;

ALTER TABLE public.account_deletion_requests
  ADD CONSTRAINT account_deletion_requests_status_check
  CHECK (
    status IN (
      'pending_recovery',
      'recovered',
      'awaiting_admin_review',
      'approved_deleted',
      'rejected',
      'cancelled'
    )
  );

-- Privacy-safe public certificate verification: mask student_name once anonymized.
CREATE OR REPLACE FUNCTION public.verify_certificate_public(p_verification_code text)
RETURNS TABLE (
  certificate_number text,
  verification_code text,
  status text,
  revocation_reason text,
  issued_at timestamptz,
  revoked_at timestamptz,
  course_title text,
  student_name text
)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT
    cert.certificate_number,
    cert.verification_code,
    cert.status,
    cert.revocation_reason,
    cert.issued_at,
    cert.revoked_at,
    c.title AS course_title,
    CASE
      WHEN p.anonymized_at IS NOT NULL THEN 'Deleted Account'
      ELSE p.full_name
    END AS student_name
  FROM public.certificates cert
  JOIN public.courses c ON c.id = cert.course_id
  JOIN public.profiles p ON p.id = cert.student_id
  WHERE cert.verification_code = p_verification_code
  LIMIT 1;
$$;

COMMIT;
