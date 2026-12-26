-- ==============================================================================
-- Nexorium Ed Tech — BUG-007 / P1-T02-F1: Payment Order Coordination & Recovery
-- Migration: 20261226000003_bug007_order_coordination.sql
--
-- Forward-only additive migration. Preserves all historical migrations,
-- historical payment records, P1-T01 atomic settlement RPC, P1-T01-C1
-- reconciliation logic, RLS policies, and least-privilege grants.
--
-- Adds:
--   1. Minimal non-sensitive coordination columns on public.payment_orders:
--      - receipt (deterministic correlation ID sent to Razorpay Orders API)
--      - gateway_status ('reserving' | 'ready' | 'unknown' | 'failed_definite')
--      - reservation_expires_at (lease expiry for crashed/stale reservations)
--      - last_error_code (short non-sensitive error code)
--   2. Partial unique index enforcing at most ONE open 'created' order per
--      (student_id, course_id), plus partial unique index on non-null receipt.
--   3. SECURITY DEFINER RPCs (service_role only, SET search_path = ''):
--      - public.reserve_payment_order(...)
--      - public.finalize_payment_order_reservation(...)
--      - public.fail_payment_order_reservation(...)
--      - public.claim_payment_order_recovery(...)
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Coordination columns (nullable/safe defaults for historical rows)
-- ------------------------------------------------------------------------------

ALTER TABLE public.payment_orders
  ADD COLUMN IF NOT EXISTS receipt text,
  ADD COLUMN IF NOT EXISTS gateway_status text,
  ADD COLUMN IF NOT EXISTS reservation_expires_at timestamptz,
  ADD COLUMN IF NOT EXISTS last_error_code text;

-- Backfill legacy rows with gateway_order_id present to 'ready' without
-- altering status, amount, currency, or timestamps.
UPDATE public.payment_orders
SET gateway_status = 'ready'
WHERE gateway_status IS NULL
  AND gateway_order_id IS NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'chk_payment_orders_gateway_status'
      AND conrelid = 'public.payment_orders'::regclass
  ) THEN
    ALTER TABLE public.payment_orders
      ADD CONSTRAINT chk_payment_orders_gateway_status
      CHECK (
        gateway_status IS NULL
        OR gateway_status IN ('reserving', 'ready', 'unknown', 'failed_definite')
      );
  END IF;
END;
$$;

-- Enforce at most one open 'created' order per (student_id, course_id) across
-- concurrent application instances, tabs, devices, and idempotency keys.
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_orders_active_student_course
  ON public.payment_orders (student_id, course_id)
  WHERE status = 'created';

-- Enforce uniqueness for non-null deterministic provider receipts.
CREATE UNIQUE INDEX IF NOT EXISTS uq_payment_orders_receipt
  ON public.payment_orders (receipt)
  WHERE receipt IS NOT NULL;

-- ------------------------------------------------------------------------------
-- 2. Atomic Order Reservation RPC
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.reserve_payment_order(
  p_student_id uuid,
  p_course_id uuid,
  p_amount_paise integer,
  p_currency text,
  p_idempotency_key text,
  p_lease_seconds integer DEFAULT 60,
  p_max_order_age_seconds integer DEFAULT 86400
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_currency text := upper(btrim(coalesce(p_currency, '')));
  v_idem text := btrim(coalesce(p_idempotency_key, ''));
  v_lease integer := greatest(10, least(coalesce(p_lease_seconds, 60), 600));
  v_max_age integer := greatest(60, coalesce(p_max_order_age_seconds, 86400));
  v_enrollment_status text;
  v_existing public.payment_orders%ROWTYPE;
  v_new_id uuid;
  v_receipt text;
  v_has_captured boolean := false;
BEGIN
  IF p_student_id IS NULL OR p_course_id IS NULL OR v_idem = '' THEN
    RETURN jsonb_build_object('outcome', 'invalid_payload');
  END IF;

  IF p_amount_paise IS NULL OR p_amount_paise <= 0 OR v_currency = '' THEN
    RETURN jsonb_build_object('outcome', 'invalid_payload');
  END IF;

  -- Serialize concurrent order reservations for the same (student, course)
  -- without blocking unrelated students or unrelated courses.
  PERFORM pg_advisory_xact_lock(
    pg_catalog.hashtextextended(p_student_id::text || ':' || p_course_id::text, 0)
  );

  -- 1. Check authoritative enrollment first.
  SELECT e.status
  INTO v_enrollment_status
  FROM public.enrollments e
  WHERE e.student_id = p_student_id
    AND e.course_id = p_course_id
    AND e.status IN ('active', 'completed')
  LIMIT 1;

  IF v_enrollment_status IS NOT NULL THEN
    RETURN jsonb_build_object(
      'outcome', 'already_enrolled',
      'enrollment_status', v_enrollment_status
    );
  END IF;

  -- 2. Check existing row by idempotency_key.
  SELECT *
  INTO v_existing
  FROM public.payment_orders po
  WHERE po.idempotency_key = v_idem
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.student_id <> p_student_id OR v_existing.course_id <> p_course_id THEN
      RETURN jsonb_build_object('outcome', 'idempotency_conflict');
    END IF;

    IF v_existing.status = 'paid' THEN
      RETURN jsonb_build_object(
        'outcome', 'already_paid',
        'order', to_jsonb(v_existing)
      );
    END IF;

    IF v_existing.status = 'refunded' THEN
      RETURN jsonb_build_object(
        'outcome', 'invalid_state',
        'order', to_jsonb(v_existing)
      );
    END IF;

    IF v_existing.status = 'created' THEN
      IF v_existing.gateway_status = 'ready' AND v_existing.gateway_order_id IS NOT NULL THEN
        SELECT EXISTS (
          SELECT 1 FROM public.payment_transactions pt
          WHERE pt.order_id = v_existing.id AND pt.status = 'captured'
        ) INTO v_has_captured;

        IF v_has_captured THEN
          RETURN jsonb_build_object(
            'outcome', 'recovery_required',
            'order', to_jsonb(v_existing)
          );
        END IF;

        IF v_existing.amount_paise = p_amount_paise
           AND upper(v_existing.currency) = v_currency
           AND v_existing.created_at > now() - make_interval(secs => v_max_age) THEN
          RETURN jsonb_build_object(
            'outcome', 'reuse_existing',
            'order', to_jsonb(v_existing)
          );
        END IF;

        -- Price/currency changed or order aged out without capture: expire it.
        UPDATE public.payment_orders
        SET status = 'expired',
            reservation_expires_at = NULL,
            last_error_code = CASE
              WHEN v_existing.amount_paise <> p_amount_paise THEN 'price_changed'
              WHEN upper(v_existing.currency) <> v_currency THEN 'currency_changed'
              ELSE 'order_expired'
            END
        WHERE id = v_existing.id;
      ELSIF v_existing.gateway_status = 'reserving' THEN
        IF v_existing.reservation_expires_at IS NOT NULL
           AND v_existing.reservation_expires_at > now() THEN
          RETURN jsonb_build_object(
            'outcome', 'reservation_in_progress',
            'order', to_jsonb(v_existing)
          );
        END IF;

        UPDATE public.payment_orders
        SET gateway_status = 'unknown',
            reservation_expires_at = NULL,
            last_error_code = 'stale_reservation'
        WHERE id = v_existing.id
        RETURNING * INTO v_existing;

        RETURN jsonb_build_object(
          'outcome', 'recovery_required',
          'order', to_jsonb(v_existing)
        );
      ELSIF v_existing.gateway_status = 'unknown' THEN
        RETURN jsonb_build_object(
          'outcome', 'recovery_required',
          'order', to_jsonb(v_existing)
        );
      ELSIF v_existing.gateway_status = 'failed_definite' THEN
        -- Reclaim the same logical attempt cleanly.
        UPDATE public.payment_orders
        SET amount_paise = p_amount_paise,
            currency = v_currency,
            gateway_status = 'reserving',
            reservation_expires_at = now() + make_interval(secs => v_lease),
            last_error_code = NULL,
            receipt = coalesce(receipt, 'nx_' || replace(id::text, '-', ''))
        WHERE id = v_existing.id
        RETURNING * INTO v_existing;

        RETURN jsonb_build_object(
          'outcome', 'reserved',
          'order', to_jsonb(v_existing)
        );
      END IF;
    END IF;
  END IF;

  -- 3. Check any other open 'created' order for (student_id, course_id).
  SELECT *
  INTO v_existing
  FROM public.payment_orders po
  WHERE po.student_id = p_student_id
    AND po.course_id = p_course_id
    AND po.status = 'created'
  FOR UPDATE;

  IF FOUND THEN
    IF v_existing.gateway_status = 'ready' AND v_existing.gateway_order_id IS NOT NULL THEN
      SELECT EXISTS (
        SELECT 1 FROM public.payment_transactions pt
        WHERE pt.order_id = v_existing.id AND pt.status = 'captured'
      ) INTO v_has_captured;

      IF v_has_captured THEN
        RETURN jsonb_build_object(
          'outcome', 'recovery_required',
          'order', to_jsonb(v_existing)
        );
      END IF;

      IF v_existing.amount_paise = p_amount_paise
         AND upper(v_existing.currency) = v_currency
         AND v_existing.created_at > now() - make_interval(secs => v_max_age) THEN
        RETURN jsonb_build_object(
          'outcome', 'reuse_existing',
          'order', to_jsonb(v_existing)
        );
      END IF;

      UPDATE public.payment_orders
      SET status = 'expired',
          reservation_expires_at = NULL,
          last_error_code = CASE
            WHEN v_existing.amount_paise <> p_amount_paise THEN 'price_changed'
            WHEN upper(v_existing.currency) <> v_currency THEN 'currency_changed'
            ELSE 'order_expired'
          END
      WHERE id = v_existing.id;
    ELSIF v_existing.gateway_status = 'reserving' THEN
      IF v_existing.reservation_expires_at IS NOT NULL
         AND v_existing.reservation_expires_at > now() THEN
        RETURN jsonb_build_object(
          'outcome', 'reservation_in_progress',
          'order', to_jsonb(v_existing)
        );
      END IF;

      UPDATE public.payment_orders
      SET gateway_status = 'unknown',
          reservation_expires_at = NULL,
          last_error_code = 'stale_reservation'
      WHERE id = v_existing.id
      RETURNING * INTO v_existing;

      RETURN jsonb_build_object(
        'outcome', 'recovery_required',
        'order', to_jsonb(v_existing)
      );
    ELSIF v_existing.gateway_status = 'unknown' THEN
      RETURN jsonb_build_object(
        'outcome', 'recovery_required',
        'order', to_jsonb(v_existing)
      );
    ELSIF v_existing.gateway_status = 'failed_definite' THEN
      UPDATE public.payment_orders
      SET status = 'failed',
          reservation_expires_at = NULL
      WHERE id = v_existing.id;
    ELSIF v_existing.gateway_status IS NULL AND v_existing.gateway_order_id IS NOT NULL THEN
      -- Legacy open order: treat as ready if matching.
      IF v_existing.amount_paise = p_amount_paise
         AND upper(v_existing.currency) = v_currency
         AND v_existing.created_at > now() - make_interval(secs => v_max_age) THEN
        UPDATE public.payment_orders
        SET gateway_status = 'ready'
        WHERE id = v_existing.id
        RETURNING * INTO v_existing;

        RETURN jsonb_build_object(
          'outcome', 'reuse_existing',
          'order', to_jsonb(v_existing)
        );
      END IF;

      UPDATE public.payment_orders
      SET status = 'expired',
          reservation_expires_at = NULL,
          last_error_code = 'order_expired'
      WHERE id = v_existing.id;
    END IF;
  END IF;

  -- 4. Guard against reusing an idempotency key that already belongs to a
  --    failed/expired row by checking if we need a fresh row.
  IF EXISTS (
    SELECT 1 FROM public.payment_orders po WHERE po.idempotency_key = v_idem
  ) THEN
    RETURN jsonb_build_object(
      'outcome', 'idempotency_key_exhausted'
    );
  END IF;

  -- 5. Insert fresh reservation slot with deterministic 35-char receipt.
  v_new_id := pg_catalog.gen_random_uuid();
  v_receipt := 'nx_' || replace(v_new_id::text, '-', '');

  INSERT INTO public.payment_orders (
    id,
    student_id,
    course_id,
    amount_paise,
    currency,
    idempotency_key,
    gateway_order_id,
    receipt,
    gateway_status,
    reservation_expires_at,
    last_error_code,
    status
  ) VALUES (
    v_new_id,
    p_student_id,
    p_course_id,
    p_amount_paise,
    v_currency,
    v_idem,
    NULL,
    v_receipt,
    'reserving',
    now() + make_interval(secs => v_lease),
    NULL,
    'created'
  )
  RETURNING * INTO v_existing;

  RETURN jsonb_build_object(
    'outcome', 'reserved',
    'order', to_jsonb(v_existing)
  );
END;
$$;

-- ------------------------------------------------------------------------------
-- 3. Finalize Reservation After Provider Order Creation
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.finalize_payment_order_reservation(
  p_order_id uuid,
  p_gateway_order_id text,
  p_amount_paise integer,
  p_currency text
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.payment_orders%ROWTYPE;
  v_gateway_order_id text := btrim(coalesce(p_gateway_order_id, ''));
  v_currency text := upper(btrim(coalesce(p_currency, '')));
BEGIN
  IF p_order_id IS NULL OR v_gateway_order_id = '' THEN
    RETURN jsonb_build_object('outcome', 'invalid_payload');
  END IF;

  SELECT *
  INTO v_order
  FROM public.payment_orders po
  WHERE po.id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'order_not_found');
  END IF;

  -- Idempotent replay of the exact same finalization.
  IF v_order.gateway_order_id = v_gateway_order_id AND v_order.gateway_status = 'ready' THEN
    RETURN jsonb_build_object('outcome', 'finalized', 'order', to_jsonb(v_order));
  END IF;

  IF v_order.gateway_order_id IS NOT NULL AND v_order.gateway_order_id <> v_gateway_order_id THEN
    RETURN jsonb_build_object('outcome', 'conflict', 'order', to_jsonb(v_order));
  END IF;

  IF v_order.amount_paise <> p_amount_paise THEN
    UPDATE public.payment_orders
    SET gateway_status = 'unknown',
        reservation_expires_at = NULL,
        last_error_code = 'amount_mismatch'
    WHERE id = v_order.id
    RETURNING * INTO v_order;

    RETURN jsonb_build_object('outcome', 'amount_mismatch', 'order', to_jsonb(v_order));
  END IF;

  IF upper(v_order.currency) <> v_currency THEN
    UPDATE public.payment_orders
    SET gateway_status = 'unknown',
        reservation_expires_at = NULL,
        last_error_code = 'currency_mismatch'
    WHERE id = v_order.id
    RETURNING * INTO v_order;

    RETURN jsonb_build_object('outcome', 'currency_mismatch', 'order', to_jsonb(v_order));
  END IF;

  BEGIN
    UPDATE public.payment_orders
    SET gateway_order_id = v_gateway_order_id,
        gateway_status = 'ready',
        reservation_expires_at = NULL,
        last_error_code = NULL
    WHERE id = v_order.id
    RETURNING * INTO v_order;
  EXCEPTION
    WHEN unique_violation THEN
      RETURN jsonb_build_object('outcome', 'conflict');
  END;

  RETURN jsonb_build_object('outcome', 'finalized', 'order', to_jsonb(v_order));
END;
$$;

-- ------------------------------------------------------------------------------
-- 4. Record Definite Failure or Unknown Outcome on a Reservation
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.fail_payment_order_reservation(
  p_order_id uuid,
  p_outcome text,
  p_error_code text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.payment_orders%ROWTYPE;
  v_code text := left(btrim(coalesce(p_error_code, '')), 64);
BEGIN
  IF p_order_id IS NULL OR p_outcome NOT IN ('failed_definite', 'unknown') THEN
    RETURN jsonb_build_object('outcome', 'invalid_payload');
  END IF;

  SELECT *
  INTO v_order
  FROM public.payment_orders po
  WHERE po.id = p_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'order_not_found');
  END IF;

  -- Never overwrite an already-ready or already-paid order.
  IF v_order.status <> 'created' OR v_order.gateway_order_id IS NOT NULL THEN
    RETURN jsonb_build_object('outcome', 'ignored', 'order', to_jsonb(v_order));
  END IF;

  IF p_outcome = 'failed_definite' THEN
    UPDATE public.payment_orders
    SET status = 'failed',
        gateway_status = 'failed_definite',
        reservation_expires_at = NULL,
        last_error_code = nullif(v_code, '')
    WHERE id = v_order.id
    RETURNING * INTO v_order;
  ELSE
    UPDATE public.payment_orders
    SET gateway_status = 'unknown',
        reservation_expires_at = NULL,
        last_error_code = nullif(v_code, '')
    WHERE id = v_order.id
    RETURNING * INTO v_order;
  END IF;

  RETURN jsonb_build_object('outcome', p_outcome, 'order', to_jsonb(v_order));
END;
$$;

-- ------------------------------------------------------------------------------
-- 5. Atomic Recovery Lease Claim
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.claim_payment_order_recovery(
  p_order_id uuid,
  p_lease_seconds integer DEFAULT 60
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.payment_orders%ROWTYPE;
  v_lease integer := greatest(10, least(coalesce(p_lease_seconds, 60), 600));
BEGIN
  IF p_order_id IS NULL THEN
    RETURN jsonb_build_object('claimed', false);
  END IF;

  SELECT *
  INTO v_order
  FROM public.payment_orders po
  WHERE po.id = p_order_id
  FOR UPDATE;

  IF NOT FOUND OR v_order.status <> 'created' OR v_order.gateway_order_id IS NOT NULL THEN
    RETURN jsonb_build_object('claimed', false, 'order', CASE WHEN FOUND THEN to_jsonb(v_order) ELSE NULL END);
  END IF;

  IF v_order.gateway_status = 'reserving'
     AND v_order.reservation_expires_at IS NOT NULL
     AND v_order.reservation_expires_at > now() THEN
    RETURN jsonb_build_object('claimed', false, 'order', to_jsonb(v_order));
  END IF;

  IF v_order.gateway_status IN ('unknown', 'reserving') THEN
    UPDATE public.payment_orders
    SET gateway_status = 'reserving',
        reservation_expires_at = now() + make_interval(secs => v_lease)
    WHERE id = v_order.id
    RETURNING * INTO v_order;

    RETURN jsonb_build_object('claimed', true, 'order', to_jsonb(v_order));
  END IF;

  RETURN jsonb_build_object('claimed', false, 'order', to_jsonb(v_order));
END;
$$;

-- ------------------------------------------------------------------------------
-- 6. Least-Privilege Grants (service_role only)
-- ------------------------------------------------------------------------------

DO $$
DECLARE
  v_fn text;
BEGIN
  FOREACH v_fn IN ARRAY ARRAY[
    'public.reserve_payment_order(uuid, uuid, integer, text, text, integer, integer)',
    'public.finalize_payment_order_reservation(uuid, text, integer, text)',
    'public.fail_payment_order_reservation(uuid, text, text)',
    'public.claim_payment_order_recovery(uuid, integer)'
  ]
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', v_fn);
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM anon', v_fn);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
      EXECUTE format('REVOKE ALL ON FUNCTION %s FROM authenticated', v_fn);
    END IF;
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'service_role') THEN
      EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', v_fn);
    END IF;
  END LOOP;
END;
$$;
