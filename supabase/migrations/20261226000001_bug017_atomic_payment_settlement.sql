-- ==============================================================================
-- Nexorium Ed Tech — BUG-017: Atomic Razorpay Settlement & Enrollment Activation
-- Migration: 20261226000001_bug017_atomic_payment_settlement.sql
-- Forward-only migration. Historical migrations are not modified.
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Payment Order Status Transition Guard
--    Allowed transitions:
--      created  -> paid | failed | expired
--      failed   -> paid
--      expired  -> paid
--      paid     -> refunded
--      refunded -> terminal
--    Same-status updates are allowed (e.g. metadata-only updates).
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.enforce_payment_order_status_transition()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
  IF NEW.status IS NOT DISTINCT FROM OLD.status THEN
    RETURN NEW;
  END IF;

  IF NOT (
    (OLD.status = 'created' AND NEW.status IN ('paid', 'failed', 'expired'))
    OR (OLD.status = 'failed' AND NEW.status = 'paid')
    OR (OLD.status = 'expired' AND NEW.status = 'paid')
    OR (OLD.status = 'paid' AND NEW.status = 'refunded')
  ) THEN
    RAISE EXCEPTION 'Invalid payment order status transition: % -> %', OLD.status, NEW.status
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_payment_orders_status_transition ON public.payment_orders;
CREATE TRIGGER trg_payment_orders_status_transition
  BEFORE UPDATE OF status ON public.payment_orders
  FOR EACH ROW EXECUTE FUNCTION public.enforce_payment_order_status_transition();

-- ------------------------------------------------------------------------------
-- 2. Atomic Payment Webhook Processing (Settlement + Failure Recording)
--    Runs as a single PostgreSQL transaction. All writes either commit together
--    or roll back together. The order row is locked FOR UPDATE to serialize
--    concurrent deliveries for the same order.
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.process_razorpay_payment_webhook(
  p_event_type text,
  p_gateway_order_id text,
  p_gateway_payment_id text,
  p_webhook_event_id text,
  p_amount_paise integer,
  p_currency text,
  p_raw_event_summary jsonb DEFAULT '{}'::jsonb
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_order public.payment_orders%ROWTYPE;
  v_existing public.payment_transactions%ROWTYPE;
  v_expected_tx_status text;
  v_transaction_id uuid;
  v_enrollment_id uuid;
  v_enrollment_status text;
  v_order_status text;
BEGIN
  -- Validate supported events and required fields.
  IF p_event_type NOT IN ('payment.captured', 'payment.failed') THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'invalid_payload');
  END IF;

  IF p_gateway_order_id IS NULL
     OR pg_catalog.btrim(p_gateway_order_id) = ''
     OR p_webhook_event_id IS NULL
     OR pg_catalog.btrim(p_webhook_event_id) = '' THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'invalid_payload');
  END IF;

  IF p_event_type = 'payment.captured'
     AND (
       p_gateway_payment_id IS NULL
       OR pg_catalog.btrim(p_gateway_payment_id) = ''
     ) THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'invalid_payload');
  END IF;

  IF p_amount_paise IS NULL
     OR p_amount_paise <= 0
     OR p_currency IS NULL
     OR pg_catalog.btrim(p_currency) = '' THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'invalid_payload');
  END IF;

  v_expected_tx_status := CASE
    WHEN p_event_type = 'payment.captured' THEN 'captured'
    ELSE 'failed'
  END;

  -- Serialize all settlement processing for this order.
  SELECT *
  INTO v_order
  FROM public.payment_orders
  WHERE gateway_order_id = p_gateway_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'order_not_found');
  END IF;

  -- Authoritative order expectation checks (before any write).
  IF p_currency IS DISTINCT FROM v_order.currency THEN
    RETURN pg_catalog.jsonb_build_object(
      'outcome', 'currency_mismatch',
      'order_id', v_order.id,
      'order_status', v_order.status
    );
  END IF;

  IF p_amount_paise IS DISTINCT FROM v_order.amount_paise THEN
    RETURN pg_catalog.jsonb_build_object(
      'outcome', 'amount_mismatch',
      'order_id', v_order.id,
      'order_status', v_order.status
    );
  END IF;

  -- Idempotency / conflict detection by event id or gateway payment id.
  SELECT *
  INTO v_existing
  FROM public.payment_transactions
  WHERE webhook_event_id = p_webhook_event_id
     OR (
       p_gateway_payment_id IS NOT NULL
       AND gateway_payment_id = p_gateway_payment_id
     )
  ORDER BY (webhook_event_id = p_webhook_event_id) DESC
  LIMIT 1;

  IF FOUND THEN
    IF v_existing.order_id = v_order.id
       AND v_existing.status = v_expected_tx_status
       AND v_existing.amount_paise = p_amount_paise THEN
      SELECT e.id
      INTO v_enrollment_id
      FROM public.enrollments e
      WHERE e.student_id = v_order.student_id
        AND e.course_id = v_order.course_id;

      RETURN pg_catalog.jsonb_build_object(
        'outcome', 'already_processed',
        'order_id', v_order.id,
        'student_id', v_order.student_id,
        'course_id', v_order.course_id,
        'order_status', v_order.status,
        'transaction_id', v_existing.id,
        'enrollment_id', v_enrollment_id,
        'already_processed', true
      );
    END IF;

    RETURN pg_catalog.jsonb_build_object(
      'outcome', 'conflict',
      'order_id', v_order.id,
      'order_status', v_order.status
    );
  END IF;

  -- ----------------------------------------------------------------------------
  -- Successful payment settlement
  -- ----------------------------------------------------------------------------
  IF p_event_type = 'payment.captured' THEN
    -- Never repeat settlement for an already-paid order.
    IF v_order.status = 'paid' THEN
      SELECT e.id
      INTO v_enrollment_id
      FROM public.enrollments e
      WHERE e.student_id = v_order.student_id
        AND e.course_id = v_order.course_id;

      RETURN pg_catalog.jsonb_build_object(
        'outcome', 'already_processed',
        'order_id', v_order.id,
        'student_id', v_order.student_id,
        'course_id', v_order.course_id,
        'order_status', v_order.status,
        'enrollment_id', v_enrollment_id,
        'already_processed', true
      );
    END IF;

    IF v_order.status = 'refunded' THEN
      RETURN pg_catalog.jsonb_build_object(
        'outcome', 'invalid_state',
        'order_id', v_order.id,
        'order_status', v_order.status
      );
    END IF;

    BEGIN
      INSERT INTO public.payment_transactions (
        order_id,
        gateway_payment_id,
        webhook_event_id,
        amount_paise,
        status,
        signature_verified,
        raw_event_summary
      )
      VALUES (
        v_order.id,
        p_gateway_payment_id,
        p_webhook_event_id,
        p_amount_paise,
        'captured',
        true,
        COALESCE(p_raw_event_summary, '{}'::jsonb)
      )
      RETURNING id INTO v_transaction_id;
    EXCEPTION
      WHEN unique_violation THEN
        RETURN pg_catalog.jsonb_build_object(
          'outcome', 'conflict',
          'order_id', v_order.id,
          'order_status', v_order.status
        );
    END;

    UPDATE public.payment_orders
    SET status = 'paid'
    WHERE id = v_order.id;

    IF NOT FOUND THEN
      RAISE EXCEPTION 'Payment order % disappeared during settlement', v_order.id;
    END IF;

    -- Activate enrollment only if none exists. Existing active/completed/revoked
    -- rows, progress_percent, completed_at, and lesson_progress are preserved.
    SELECT e.id, e.status
    INTO v_enrollment_id, v_enrollment_status
    FROM public.enrollments e
    WHERE e.student_id = v_order.student_id
      AND e.course_id = v_order.course_id
    FOR UPDATE;

    IF NOT FOUND THEN
      BEGIN
        INSERT INTO public.enrollments (
          student_id,
          course_id,
          status,
          progress_percent
        )
        VALUES (
          v_order.student_id,
          v_order.course_id,
          'active',
          0
        )
        RETURNING id INTO v_enrollment_id;

        v_enrollment_status := 'active';
      EXCEPTION
        WHEN unique_violation THEN
          -- A concurrent settlement for another order of the same student and
          -- course created the enrollment first. Reuse it as-is (no downgrade).
          SELECT e.id, e.status
          INTO STRICT v_enrollment_id, v_enrollment_status
          FROM public.enrollments e
          WHERE e.student_id = v_order.student_id
            AND e.course_id = v_order.course_id;
      END;
    END IF;

    RETURN pg_catalog.jsonb_build_object(
      'outcome', 'settled',
      'order_id', v_order.id,
      'student_id', v_order.student_id,
      'course_id', v_order.course_id,
      'order_status', 'paid',
      'transaction_id', v_transaction_id,
      'enrollment_id', v_enrollment_id,
      'enrollment_status', v_enrollment_status,
      'already_processed', false
    );
  END IF;

  -- ----------------------------------------------------------------------------
  -- Failed payment attempt recording
  -- ----------------------------------------------------------------------------
  BEGIN
    INSERT INTO public.payment_transactions (
      order_id,
      gateway_payment_id,
      webhook_event_id,
      amount_paise,
      status,
      signature_verified,
      raw_event_summary
    )
    VALUES (
      v_order.id,
      p_gateway_payment_id,
      p_webhook_event_id,
      p_amount_paise,
      'failed',
      true,
      COALESCE(p_raw_event_summary, '{}'::jsonb)
    )
    RETURNING id INTO v_transaction_id;
  EXCEPTION
    WHEN unique_violation THEN
      RETURN pg_catalog.jsonb_build_object(
        'outcome', 'conflict',
        'order_id', v_order.id,
        'order_status', v_order.status
      );
  END;

  -- Only created -> failed. A paid/refunded/expired order is never downgraded.
  IF v_order.status = 'created' THEN
    UPDATE public.payment_orders
    SET status = 'failed'
    WHERE id = v_order.id
      AND status = 'created';

    SELECT status
    INTO v_order_status
    FROM public.payment_orders
    WHERE id = v_order.id;
  ELSE
    v_order_status := v_order.status;
  END IF;

  RETURN pg_catalog.jsonb_build_object(
    'outcome', 'failed_recorded',
    'order_id', v_order.id,
    'student_id', v_order.student_id,
    'course_id', v_order.course_id,
    'order_status', v_order_status,
    'transaction_id', v_transaction_id,
    'already_processed', false
  );
END;
$$;

COMMENT ON FUNCTION public.process_razorpay_payment_webhook(
  text, text, text, text, integer, text, jsonb
) IS
  'BUG-017: Atomically settles verified Razorpay payment events (transaction ledger, order status, enrollment) with row locking and idempotency. Trusted backend (service_role) only.';

-- ------------------------------------------------------------------------------
-- 3. Least-Privilege Execution Permissions
--    Revoke default PUBLIC execute; allow only trusted backend service_role.
-- ------------------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.enforce_payment_order_status_transition() FROM PUBLIC;
REVOKE ALL ON FUNCTION public.process_razorpay_payment_webhook(
  text, text, text, text, integer, text, jsonb
) FROM PUBLIC;

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'anon') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.process_razorpay_payment_webhook(text, text, text, text, integer, text, jsonb) FROM anon';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'authenticated') THEN
    EXECUTE 'REVOKE ALL ON FUNCTION public.process_razorpay_payment_webhook(text, text, text, text, integer, text, jsonb) FROM authenticated';
  END IF;

  IF EXISTS (SELECT 1 FROM pg_catalog.pg_roles WHERE rolname = 'service_role') THEN
    EXECUTE 'GRANT EXECUTE ON FUNCTION public.process_razorpay_payment_webhook(text, text, text, text, integer, text, jsonb) TO service_role';
  END IF;
END;
$$;
