-- ==============================================================================
-- Nexorium Ed Tech — BUG-017 (P1-T01-C1): Second-Capture Reconciliation Hardening
-- Migration: 20261226000002_bug017_c1_reconciliation_hardening.sql
-- Forward-only corrective migration; builds on 20261226000001.
--
-- Purpose:
--   1. Genuine duplicate webhook deliveries (same webhook_event_id or same
--      gateway_payment_id) remain idempotent (outcome: already_processed).
--   2. A DISTINCT captured payment (new gateway_payment_id, new event) against
--      an already-paid order is durably recorded in the existing
--      payment_transactions ledger as a reconciliation-required capture
--      (outcome: reconciliation_required). No schema expansion is needed:
--      the existing captured status + raw_event_summary flags identify it.
--      A paid order with no previously captured transaction is flagged with a
--      distinct reason so historical missing-ledger states remain visible.
--   3. The order stays paid and the existing enrollment (including completed
--      status and learning progress) is never modified or duplicated.
--   4. Repeated delivery of the same reconciliation event matches the recorded
--      ledger row and returns already_processed without creating duplicates.
--   5. A captured event for a refunded order remains invalid_state (no writes).
--   6. New ledger rows store currency/amountPaise in raw_event_summary so the
--      read-only reconciliation audit can detect currency/amount mismatches.
--   7. Least-privilege grants are re-asserted (service_role only).
--
-- No tables, columns, statuses, or historical migrations are modified.
-- ==============================================================================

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
  v_summary jsonb;
  v_existing_capture_id uuid;
  v_reconciliation_reason text;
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

  -- Serialize all processing for this order.
  SELECT *
  INTO v_order
  FROM public.payment_orders
  WHERE gateway_order_id = p_gateway_order_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN pg_catalog.jsonb_build_object('outcome', 'order_not_found');
  END IF;

  -- Idempotency / conflict detection first: a genuine duplicate delivery
  -- (same event id or same gateway payment id) is never re-recorded.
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
      SELECT e.id, e.status
      INTO v_enrollment_id, v_enrollment_status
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
        'enrollment_status', v_enrollment_status,
        'already_processed', true
      );
    END IF;

    RETURN pg_catalog.jsonb_build_object(
      'outcome', 'conflict',
      'order_id', v_order.id,
      'order_status', v_order.status
    );
  END IF;

  -- Summary stored on every new ledger row (existing columns only).
  v_summary := COALESCE(p_raw_event_summary, '{}'::jsonb)
    || pg_catalog.jsonb_build_object(
      'currency', p_currency,
      'amountPaise', p_amount_paise
    );

  -- ----------------------------------------------------------------------------
  -- Captured payment events
  -- ----------------------------------------------------------------------------
  IF p_event_type = 'payment.captured' THEN
    -- A captured event for a refunded order is never settled.
    IF v_order.status = 'refunded' THEN
      RETURN pg_catalog.jsonb_build_object(
        'outcome', 'invalid_state',
        'order_id', v_order.id,
        'order_status', v_order.status
      );
    END IF;

    -- Distinct captured payment on an already-paid order: durably record it
    -- as a reconciliation-required capture. The order remains paid and the
    -- existing enrollment is left untouched.
    IF v_order.status = 'paid' THEN
      SELECT t.id
      INTO v_existing_capture_id
      FROM public.payment_transactions t
      WHERE t.order_id = v_order.id
        AND t.status = 'captured'
      ORDER BY t.created_at ASC, t.id ASC
      LIMIT 1;

      v_reconciliation_reason := CASE
        WHEN v_existing_capture_id IS NULL
          THEN 'capture_on_paid_order_without_existing_capture'
        ELSE 'distinct_capture_on_paid_order'
      END;

      v_summary := v_summary || pg_catalog.jsonb_build_object(
        'reconciliationRequired', true,
        'reconciliationReason', v_reconciliation_reason,
        'existingCapturedTransactionId', v_existing_capture_id,
        'amountMatchesOrder', (p_amount_paise = v_order.amount_paise),
        'currencyMatchesOrder', (p_currency IS NOT DISTINCT FROM v_order.currency)
      );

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
          v_summary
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

      SELECT e.id, e.status
      INTO v_enrollment_id, v_enrollment_status
      FROM public.enrollments e
      WHERE e.student_id = v_order.student_id
        AND e.course_id = v_order.course_id;

      RETURN pg_catalog.jsonb_build_object(
        'outcome', 'reconciliation_required',
        'reason', v_reconciliation_reason,
        'order_id', v_order.id,
        'student_id', v_order.student_id,
        'course_id', v_order.course_id,
        'order_status', 'paid',
        'transaction_id', v_transaction_id,
        'existing_transaction_id', v_existing_capture_id,
        'enrollment_id', v_enrollment_id,
        'enrollment_status', v_enrollment_status,
        'amount_paise', p_amount_paise,
        'currency', p_currency,
        'amount_matches_order', (p_amount_paise = v_order.amount_paise),
        'currency_matches_order', (p_currency IS NOT DISTINCT FROM v_order.currency),
        'already_processed', false
      );
    END IF;

    -- Authoritative order expectation checks (before any settlement write).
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
        v_summary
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
      v_summary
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
  'BUG-017: Atomically settles verified Razorpay payment events (ledger, order status, enrollment) with row locking and idempotency. Distinct captures on paid orders are durably recorded as reconciliation_required (P1-T01-C1). Trusted backend (service_role) only.';

-- ------------------------------------------------------------------------------
-- Least-Privilege Execution Permissions (re-asserted; signature unchanged)
-- ------------------------------------------------------------------------------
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
