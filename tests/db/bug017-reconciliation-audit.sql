-- ==============================================================================
-- Nexorium Ed Tech — BUG-017 Historical Settlement Consistency Audit
-- File: tests/db/bug017-reconciliation-audit.sql
--
-- READ-ONLY DIAGNOSTIC: SELECT statements only. No INSERT/UPDATE/DELETE/DDL,
-- no automatic financial corrections, no automatic enrollment activation.
--
-- Usage (run against a dedicated/maintenance session or read replica):
--   psql -X -q -A -t -v ON_ERROR_STOP=1 \
--     -f tests/db/bug017-reconciliation-audit.sql "$DATABASE_URL"
-- (Options are placed before the database URL so the command works on both
--  POSIX and Windows psql builds. A read-only session is recommended:
--  SET default_transaction_read_only = on;)
--
-- Output: one row containing a JSON array of findings:
--   { check_code, severity, order_id, transaction_id, student_id, course_id, details }
-- Only internal UUIDs and payment metadata are returned (no names, emails,
-- phone numbers, or other personal data).
--
-- Check codes:
--   captured_transaction_without_paid_order
--   paid_order_without_captured_transaction
--   paid_order_without_expected_enrollment
--   captured_transaction_without_expected_enrollment
--   multiple_captured_payments_for_order
--   reconciliation_required_capture
--   captured_amount_mismatch
--   captured_currency_mismatch
--   enrollment_progress_course_mismatch
--   transaction_reference_mismatch
--
-- Legitimate states deliberately excluded from false positives:
--   * Order status 'refunded': captured transactions and revoked enrollments are
--     valid; refunded orders are not required to have an active enrollment.
--   * Orders in 'created', 'failed', or 'expired' with no captured transaction.
--   * Enrollments with status 'revoked' only cause findings for orders still paid.
--   * Legacy transaction summaries without recorded currency/amount metadata are
--     not flagged for currency mismatch.
--
-- Note on ownership: enrollments have no direct payment_order_id foreign key, so
-- order/enrollment ownership is evaluated by matching (student_id, course_id)
-- in the expected-enrollment checks. Enrollment-to-lesson ownership is checked
-- via lesson_progress, and transaction-to-order references via raw_event_summary.
-- ==============================================================================
WITH
captured_tx AS (
  SELECT
    t.id AS transaction_id,
    t.order_id,
    t.gateway_payment_id,
    t.amount_paise,
    t.raw_event_summary,
    o.student_id,
    o.course_id,
    o.status AS order_status,
    o.amount_paise AS order_amount_paise,
    o.currency AS order_currency,
    o.gateway_order_id
  FROM public.payment_transactions t
  JOIN public.payment_orders o ON o.id = t.order_id
  WHERE t.status = 'captured'
),
expected_enrollment AS (
  SELECT e.student_id, e.course_id, e.id, e.status
  FROM public.enrollments e
  WHERE e.status IN ('active', 'completed')
),
findings AS (
  -- 1. Captured transaction without paid order (refunded orders are valid)
  SELECT
    'captured_transaction_without_paid_order'::text AS check_code,
    'high'::text AS severity,
    c.order_id,
    c.transaction_id,
    c.student_id,
    c.course_id,
    pg_catalog.jsonb_build_object(
      'orderStatus', c.order_status,
      'gatewayPaymentId', c.gateway_payment_id,
      'transactionAmountPaise', c.amount_paise,
      'orderAmountPaise', c.order_amount_paise
    ) AS details
  FROM captured_tx c
  WHERE c.order_status NOT IN ('paid', 'refunded')

  UNION ALL

  -- 2. Paid order without a captured transaction
  SELECT
    'paid_order_without_captured_transaction'::text,
    'high'::text,
    o.id,
    NULL::uuid,
    o.student_id,
    o.course_id,
    pg_catalog.jsonb_build_object(
      'orderStatus', o.status,
      'amountPaise', o.amount_paise,
      'currency', o.currency
    )
  FROM public.payment_orders o
  WHERE o.status = 'paid'
    AND NOT EXISTS (
      SELECT 1
      FROM public.payment_transactions t
      WHERE t.order_id = o.id
        AND t.status = 'captured'
    )

  UNION ALL

  -- 3. Paid order without an active/completed expected enrollment
  SELECT
    'paid_order_without_expected_enrollment'::text,
    'high'::text,
    o.id,
    NULL::uuid,
    o.student_id,
    o.course_id,
    pg_catalog.jsonb_build_object(
      'orderStatus', o.status,
      'enrollmentStatus', e.status
    )
  FROM public.payment_orders o
  LEFT JOIN public.enrollments e
    ON e.student_id = o.student_id
   AND e.course_id = o.course_id
  WHERE o.status = 'paid'
    AND (e.id IS NULL OR e.status NOT IN ('active', 'completed'))

  UNION ALL

  -- 4. Captured transaction without expected enrollment (refunded orders valid)
  SELECT
    'captured_transaction_without_expected_enrollment'::text,
    'high'::text,
    c.order_id,
    c.transaction_id,
    c.student_id,
    c.course_id,
    pg_catalog.jsonb_build_object(
      'orderStatus', c.order_status,
      'gatewayPaymentId', c.gateway_payment_id,
      'transactionAmountPaise', c.amount_paise
    )
  FROM captured_tx c
  WHERE c.order_status <> 'refunded'
    AND NOT EXISTS (
      SELECT 1
      FROM expected_enrollment ee
      WHERE ee.student_id = c.student_id
        AND ee.course_id = c.course_id
    )

  UNION ALL

  -- 5. Multiple distinct captured payments for one order
  SELECT
    'multiple_captured_payments_for_order'::text,
    'medium'::text,
    agg.order_id,
    NULL::uuid,
    o.student_id,
    o.course_id,
    pg_catalog.jsonb_build_object(
      'capturedCount', agg.captured_count,
      'capturedPayments', agg.captured_payments
    )
  FROM (
    SELECT
      c.order_id,
      count(*)::int AS captured_count,
      pg_catalog.jsonb_agg(
        pg_catalog.jsonb_build_object(
          'transactionId', c.transaction_id,
          'gatewayPaymentId', c.gateway_payment_id,
          'amountPaise', c.amount_paise,
          'reconciliationRequired',
            COALESCE((c.raw_event_summary ->> 'reconciliationRequired') = 'true', false)
        )
        ORDER BY c.transaction_id
      ) AS captured_payments
    FROM captured_tx c
    GROUP BY c.order_id
    HAVING count(*) > 1
  ) agg
  JOIN public.payment_orders o ON o.id = agg.order_id

  UNION ALL

  -- 6. Capture durably flagged as reconciliation-required during processing
  SELECT
    'reconciliation_required_capture'::text,
    'medium'::text,
    c.order_id,
    c.transaction_id,
    c.student_id,
    c.course_id,
    pg_catalog.jsonb_build_object(
      'orderStatus', c.order_status,
      'gatewayPaymentId', c.gateway_payment_id,
      'reason', c.raw_event_summary ->> 'reconciliationReason',
      'existingCapturedTransactionId',
        c.raw_event_summary ->> 'existingCapturedTransactionId',
      'amountMatchesOrder',
        COALESCE((c.raw_event_summary ->> 'amountMatchesOrder') = 'true', false),
      'currencyMatchesOrder',
        COALESCE((c.raw_event_summary ->> 'currencyMatchesOrder') = 'true', false)
    )
  FROM captured_tx c
  WHERE COALESCE((c.raw_event_summary ->> 'reconciliationRequired') = 'true', false)

  UNION ALL

  -- 7. Captured transaction amount differs from the order amount
  SELECT
    'captured_amount_mismatch'::text,
    'high'::text,
    c.order_id,
    c.transaction_id,
    c.student_id,
    c.course_id,
    pg_catalog.jsonb_build_object(
      'transactionAmountPaise', c.amount_paise,
      'orderAmountPaise', c.order_amount_paise,
      'gatewayPaymentId', c.gateway_payment_id
    )
  FROM captured_tx c
  WHERE c.amount_paise <> c.order_amount_paise

  UNION ALL

  -- 8. Captured transaction recorded currency differs from order currency
  SELECT
    'captured_currency_mismatch'::text,
    'high'::text,
    c.order_id,
    c.transaction_id,
    c.student_id,
    c.course_id,
    pg_catalog.jsonb_build_object(
      'transactionCurrency',
        upper(COALESCE(NULLIF(c.raw_event_summary ->> 'recordedCurrency', ''),
                       NULLIF(c.raw_event_summary ->> 'currency', ''))),
      'orderCurrency', upper(c.order_currency),
      'gatewayPaymentId', c.gateway_payment_id
    )
  FROM captured_tx c
  WHERE upper(COALESCE(NULLIF(c.raw_event_summary ->> 'recordedCurrency', ''),
                      NULLIF(c.raw_event_summary ->> 'currency', ''))) IS NOT NULL
    AND upper(COALESCE(NULLIF(c.raw_event_summary ->> 'recordedCurrency', ''),
                      NULLIF(c.raw_event_summary ->> 'currency', ''))) <> upper(c.order_currency)

  UNION ALL

  -- 9. Enrollment/learning-content ownership inconsistency:
  --    lesson_progress lesson belongs to a different course than enrollment
  SELECT
    'enrollment_progress_course_mismatch'::text,
    'medium'::text,
    NULL::uuid,
    NULL::uuid,
    e.student_id,
    e.course_id,
    pg_catalog.jsonb_build_object(
      'enrollmentId', e.id,
      'lessonId', lp.lesson_id,
      'lessonCourseId', m.course_id,
      'isCompleted', lp.is_completed
    )
  FROM public.lesson_progress lp
  JOIN public.enrollments e ON e.id = lp.enrollment_id
  JOIN public.lessons l ON l.id = lp.lesson_id
  JOIN public.course_modules m ON m.id = l.module_id
  WHERE m.course_id <> e.course_id

  UNION ALL

  -- 10. Transaction reference/order ownership inconsistency:
  --    raw_event_summary gateway references disagree with stored order/columns
  SELECT
    'transaction_reference_mismatch'::text,
    'medium'::text,
    o.id,
    t.id,
    o.student_id,
    o.course_id,
    pg_catalog.jsonb_build_object(
      'summaryGatewayOrderId', t.raw_event_summary ->> 'gatewayOrderId',
      'orderGatewayOrderId', o.gateway_order_id,
      'summaryGatewayPaymentId', t.raw_event_summary ->> 'gatewayPaymentId',
      'transactionGatewayPaymentId', t.gateway_payment_id
    )
  FROM public.payment_transactions t
  JOIN public.payment_orders o ON o.id = t.order_id
  WHERE (
      t.raw_event_summary ? 'gatewayOrderId'
      AND (t.raw_event_summary ->> 'gatewayOrderId') IS DISTINCT FROM o.gateway_order_id
    )
    OR (
      t.raw_event_summary ? 'gatewayPaymentId'
      AND (t.raw_event_summary ->> 'gatewayPaymentId') IS DISTINCT FROM t.gateway_payment_id
    )
)
SELECT COALESCE(
  pg_catalog.jsonb_agg(
    pg_catalog.jsonb_build_object(
      'check_code', f.check_code,
      'severity', f.severity,
      'order_id', f.order_id,
      'transaction_id', f.transaction_id,
      'student_id', f.student_id,
      'course_id', f.course_id,
      'details', f.details
    )
    ORDER BY f.check_code, f.order_id NULLS LAST, f.transaction_id NULLS LAST
  ),
  '[]'::jsonb
) AS findings
FROM findings f;
