-- ==============================================================================
-- Nexorium Ed Tech — Phase 5: Razorpay Payments & Verifiable Certificates
-- Migration: 20261203000005_phase5_payments_certificates.sql
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Tables
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.payment_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE RESTRICT,
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  currency text NOT NULL DEFAULT 'INR',
  idempotency_key text NOT NULL UNIQUE,
  gateway_order_id text UNIQUE,
  status text NOT NULL DEFAULT 'created' CHECK (
    status IN ('created', 'paid', 'failed', 'expired', 'refunded')
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payment_orders_student_id
  ON public.payment_orders(student_id);
CREATE INDEX IF NOT EXISTS idx_payment_orders_course_status
  ON public.payment_orders(course_id, status);

DROP TRIGGER IF EXISTS trg_payment_orders_updated_at ON public.payment_orders;
CREATE TRIGGER trg_payment_orders_updated_at
  BEFORE UPDATE ON public.payment_orders
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.payment_transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  order_id uuid NOT NULL REFERENCES public.payment_orders(id) ON DELETE RESTRICT,
  gateway_payment_id text UNIQUE,
  webhook_event_id text UNIQUE,
  amount_paise integer NOT NULL CHECK (amount_paise > 0),
  status text NOT NULL CHECK (
    status IN ('captured', 'failed', 'refunded')
  ),
  signature_verified boolean NOT NULL DEFAULT false,
  raw_event_summary jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_payment_transactions_order_id
  ON public.payment_transactions(order_id);

CREATE TABLE IF NOT EXISTS public.certificates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE RESTRICT,
  enrollment_id uuid NOT NULL REFERENCES public.enrollments(id) ON DELETE RESTRICT,
  certificate_number text NOT NULL UNIQUE,
  verification_code text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'issued' CHECK (
    status IN ('issued', 'revoked')
  ),
  revocation_reason text,
  issued_at timestamptz NOT NULL DEFAULT now(),
  revoked_at timestamptz,
  CONSTRAINT uq_certificates_student_course UNIQUE (student_id, course_id),
  CONSTRAINT chk_certificate_revocation_reason CHECK (
    (status = 'revoked' AND revocation_reason IS NOT NULL)
    OR (status <> 'revoked')
  )
);

CREATE INDEX IF NOT EXISTS idx_certificates_student_id
  ON public.certificates(student_id);
CREATE INDEX IF NOT EXISTS idx_certificates_verification_code
  ON public.certificates(verification_code);

-- ------------------------------------------------------------------------------
-- 2. Enable Row Level Security (RLS) on ALL 3 Phase 5 Tables
-- ------------------------------------------------------------------------------

ALTER TABLE public.payment_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.certificates ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- 3. Least-Privilege RLS Policies
-- ------------------------------------------------------------------------------

-- 3.1 payment_orders (students SELECT own; no direct client mutations)
DROP POLICY IF EXISTS payment_orders_select_own ON public.payment_orders;
CREATE POLICY payment_orders_select_own ON public.payment_orders
  FOR SELECT USING (
    student_id = auth.uid()
    OR public.is_platform_or_super_admin()
  );

-- 3.2 payment_transactions (students SELECT own via order_id; no direct client mutations)
DROP POLICY IF EXISTS payment_transactions_select_own ON public.payment_transactions;
CREATE POLICY payment_transactions_select_own ON public.payment_transactions
  FOR SELECT USING (
    public.is_platform_or_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.payment_orders po
      WHERE po.id = payment_transactions.order_id
        AND po.student_id = auth.uid()
    )
  );

-- 3.3 certificates (students SELECT own; admins manage; no direct student mutations)
DROP POLICY IF EXISTS certificates_select_own ON public.certificates;
CREATE POLICY certificates_select_own ON public.certificates
  FOR SELECT USING (
    student_id = auth.uid()
    OR public.is_platform_or_super_admin()
  );

DROP POLICY IF EXISTS certificates_admin_manage ON public.certificates;
CREATE POLICY certificates_admin_manage ON public.certificates
  FOR ALL USING (public.is_platform_or_super_admin())
  WITH CHECK (public.is_platform_or_super_admin());

-- ------------------------------------------------------------------------------
-- 4. Safe Public Certificate Verification RPC (Non-Sensitive Fields Only)
-- ------------------------------------------------------------------------------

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
    p.full_name AS student_name
  FROM public.certificates cert
  JOIN public.courses c ON c.id = cert.course_id
  JOIN public.profiles p ON p.id = cert.student_id
  WHERE cert.verification_code = p_verification_code
  LIMIT 1;
$$;
