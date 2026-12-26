-- ==============================================================================
-- Nexorium Ed Tech — Batch 01 (BUG-032 Reliability): Notification Reconciliation
-- Migration: 20261227000001_batch01_notification_reconciliation.sql
--
-- Forward-only additive migration. Does NOT modify any historical migration,
-- financial RPC, or existing records.
--
-- Addresses the post-commit emitEventSafely interruption gap by providing an
-- idempotent, service-role-only reconciliation function that scans recently
-- committed authoritative business records and enqueues any missing durable
-- notification_outbox intents without ever sending email inside transactions.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.reconcile_missing_notification_intents(
  p_lookback_hours integer DEFAULT 24,
  p_limit integer DEFAULT 100
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_hours integer := GREATEST(1, LEAST(COALESCE(p_lookback_hours, 24), 720));
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_limit, 100), 500));
  v_cutoff timestamptz := now() - make_interval(hours => v_hours);
  v_inserted_payments integer := 0;
  v_inserted_enrollments integer := 0;
  v_inserted_certificates integer := 0;
  v_inserted_grades integer := 0;
BEGIN
  -- 1. Settled paid payment transactions missing payment.captured.settled outbox intent.
  WITH missing_payments AS (
    SELECT
      pt.id AS tx_id,
      po.student_id,
      po.amount_paise,
      c.title AS course_title
    FROM public.payment_transactions pt
    INNER JOIN public.payment_orders po ON po.id = pt.order_id
    INNER JOIN public.courses c ON c.id = po.course_id
    WHERE pt.status = 'captured'
      AND po.status = 'paid'
      AND COALESCE(pt.raw_event_summary->>'reconciliationRequired', 'false') <> 'true'
      AND pt.created_at >= v_cutoff
      AND NOT EXISTS (
        SELECT 1
        FROM public.notification_outbox o
        WHERE o.idempotency_key = 'payment.captured.settled:' || pt.id::text || ':' || po.student_id::text || ':in_app'
      )
    ORDER BY pt.created_at ASC
    LIMIT v_limit
  ),
  ins_payments AS (
    INSERT INTO public.notification_outbox (
      event_type,
      recipient_user_id,
      delivery_channel,
      template_key,
      payload,
      idempotency_key
    )
    SELECT
      'payment.captured.settled',
      mp.student_id,
      'in_app',
      'in_app',
      jsonb_build_object(
        'occurrenceId', mp.tx_id::text,
        'sourceId', mp.tx_id::text,
        'actionUrl', '/dashboard/courses',
        'notificationType', 'payment',
        'title', 'Payment Confirmed: ' || LEFT(mp.course_title, 140),
        'message', 'Your payment of INR ' || to_char(mp.amount_paise::numeric / 100.0, 'FM999999990.00') || ' for ' || LEFT(mp.course_title, 140) || ' has been confirmed.'
      ),
      'payment.captured.settled:' || mp.tx_id::text || ':' || mp.student_id::text || ':in_app'
    FROM missing_payments mp
    ON CONFLICT (idempotency_key) DO NOTHING
    RETURNING id
  )
  SELECT count(*)::integer INTO v_inserted_payments FROM ins_payments;

  -- 2. Active/completed enrollments missing enrollment.activated outbox intent.
  WITH missing_enrollments AS (
    SELECT
      e.id AS enrollment_id,
      e.student_id,
      CASE
        WHEN EXISTS (
          SELECT 1
          FROM public.payment_orders po
          WHERE po.student_id = e.student_id
            AND po.course_id = e.course_id
            AND po.status = 'paid'
        ) THEN 'paid'
        ELSE 'free'
      END AS suffix,
      c.title AS course_title
    FROM public.enrollments e
    INNER JOIN public.courses c ON c.id = e.course_id
    WHERE e.status IN ('active', 'completed')
      AND e.enrolled_at >= v_cutoff
      AND NOT EXISTS (
        SELECT 1
        FROM public.notification_outbox o
        WHERE o.idempotency_key = 'enrollment.activated:' || e.id::text || '.' ||
          (CASE
            WHEN EXISTS (
              SELECT 1
              FROM public.payment_orders po
              WHERE po.student_id = e.student_id
                AND po.course_id = e.course_id
                AND po.status = 'paid'
            ) THEN 'paid'
            ELSE 'free'
          END) ||
          ':' || e.student_id::text || ':in_app'
      )
    ORDER BY e.enrolled_at ASC
    LIMIT v_limit
  ),
  ins_enrollments AS (
    INSERT INTO public.notification_outbox (
      event_type,
      recipient_user_id,
      delivery_channel,
      template_key,
      payload,
      idempotency_key
    )
    SELECT
      'enrollment.activated',
      me.student_id,
      'in_app',
      'in_app',
      jsonb_build_object(
        'occurrenceId', me.enrollment_id::text || '.' || me.suffix,
        'sourceId', me.enrollment_id::text,
        'actionUrl', '/dashboard/courses',
        'notificationType', 'enrollment',
        'title', 'Enrolled: ' || LEFT(me.course_title, 140),
        'message', 'You are now enrolled in ' || LEFT(me.course_title, 140) || '. Open My Learning to start immediately.'
      ),
      'enrollment.activated:' || me.enrollment_id::text || '.' || me.suffix || ':' || me.student_id::text || ':in_app'
    FROM missing_enrollments me
    ON CONFLICT (idempotency_key) DO NOTHING
    RETURNING id
  )
  SELECT count(*)::integer INTO v_inserted_enrollments FROM ins_enrollments;

  -- 3. Issued certificates missing certificate.issued outbox intent.
  WITH missing_certs AS (
    SELECT
      cert.id AS certificate_id,
      cert.student_id,
      cert.certificate_number,
      c.title AS course_title
    FROM public.certificates cert
    INNER JOIN public.courses c ON c.id = cert.course_id
    WHERE cert.status = 'issued'
      AND cert.issued_at >= v_cutoff
      AND NOT EXISTS (
        SELECT 1
        FROM public.notification_outbox o
        WHERE o.idempotency_key = 'certificate.issued:' || cert.id::text || ':' || cert.student_id::text || ':in_app'
      )
    ORDER BY cert.issued_at ASC
    LIMIT v_limit
  ),
  ins_certs AS (
    INSERT INTO public.notification_outbox (
      event_type,
      recipient_user_id,
      delivery_channel,
      template_key,
      payload,
      idempotency_key
    )
    SELECT
      'certificate.issued',
      mc.student_id,
      'in_app',
      'in_app',
      jsonb_build_object(
        'occurrenceId', mc.certificate_id::text,
        'sourceId', mc.certificate_id::text,
        'actionUrl', '/dashboard/certificates',
        'notificationType', 'certificate',
        'title', 'Certificate Issued: ' || LEFT(mc.course_title, 140),
        'message', 'Your certificate (' || mc.certificate_number || ') for ' || LEFT(mc.course_title, 140) || ' has been issued.'
      ),
      'certificate.issued:' || mc.certificate_id::text || ':' || mc.student_id::text || ':in_app'
    FROM missing_certs mc
    ON CONFLICT (idempotency_key) DO NOTHING
    RETURNING id
  )
  SELECT count(*)::integer INTO v_inserted_certificates FROM ins_certs;

  -- 4. Graded assignment submissions missing assignment.graded outbox intent.
  WITH missing_grades AS (
    SELECT
      s.id AS submission_id,
      s.student_id,
      s.score,
      a.title AS assignment_title,
      a.max_score
    FROM public.submissions s
    INNER JOIN public.assignments a ON a.id = s.assignment_id
    WHERE s.status = 'graded'
      AND s.graded_at IS NOT NULL
      AND s.graded_at >= v_cutoff
      AND NOT EXISTS (
        SELECT 1
        FROM public.notification_outbox o
        WHERE o.idempotency_key = 'assignment.graded:' || s.id::text || '.graded:' || s.student_id::text || ':in_app'
      )
    ORDER BY s.graded_at ASC
    LIMIT v_limit
  ),
  ins_grades AS (
    INSERT INTO public.notification_outbox (
      event_type,
      recipient_user_id,
      delivery_channel,
      template_key,
      payload,
      idempotency_key
    )
    SELECT
      'assignment.graded',
      mg.student_id,
      'in_app',
      'in_app',
      jsonb_build_object(
        'occurrenceId', mg.submission_id::text || '.graded',
        'sourceId', mg.submission_id::text,
        'actionUrl', '/dashboard/courses',
        'notificationType', 'assessment',
        'title', 'Assignment Graded: ' || LEFT(mg.assignment_title, 140),
        'message', 'Your submission for "' || LEFT(mg.assignment_title, 140) || '" has been graded: ' || COALESCE(mg.score::text, '0') || ' / ' || mg.max_score::text || '.'
      ),
      'assignment.graded:' || mg.submission_id::text || '.graded:' || mg.student_id::text || ':in_app'
    FROM missing_grades mg
    ON CONFLICT (idempotency_key) DO NOTHING
    RETURNING id
  )
  SELECT count(*)::integer INTO v_inserted_grades FROM ins_grades;

  RETURN jsonb_build_object(
    'lookbackHours', v_hours,
    'inserted', v_inserted_payments + v_inserted_enrollments + v_inserted_certificates + v_inserted_grades,
    'byEventType', jsonb_build_object(
      'payment.captured.settled', v_inserted_payments,
      'enrollment.activated', v_inserted_enrollments,
      'certificate.issued', v_inserted_certificates,
      'assignment.graded', v_inserted_grades
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.reconcile_missing_notification_intents(integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.reconcile_missing_notification_intents(integer, integer)
  TO service_role;
