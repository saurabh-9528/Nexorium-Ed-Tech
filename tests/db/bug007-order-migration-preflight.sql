-- ==============================================================================
-- Nexorium Ed Tech — BUG-007 / P1-T02-F1-C1: Read-Only Migration Preflight Audit
-- File: tests/db/bug007-order-migration-preflight.sql
--
-- Strictly SELECT-only. Zero DDL/DML. Compatible with the pre-20261226000003
-- schema (does NOT reference receipt, gateway_status, reservation_expires_at,
-- or last_error_code). Returns a single JSON object summarizing migration
-- readiness and any blocking records (IDs/counts/status metadata only; NO PII).
--
-- Run in a read-only transaction:
--   SET default_transaction_read_only = on;
--   \i tests/db/bug007-order-migration-preflight.sql
-- ==============================================================================

WITH duplicate_open_orders AS (
  SELECT
    po.student_id,
    po.course_id,
    count(*) AS open_order_count,
    array_agg(po.id ORDER BY po.created_at ASC, po.id ASC) AS order_ids,
    array_agg(po.gateway_order_id ORDER BY po.created_at ASC, po.id ASC) AS gateway_order_ids,
    min(po.created_at) AS oldest_created_at,
    max(po.created_at) AS newest_created_at
  FROM public.payment_orders po
  WHERE po.status = 'created'
  GROUP BY po.student_id, po.course_id
  HAVING count(*) > 1
),
open_orders_missing_gateway_id AS (
  SELECT
    po.id AS order_id,
    po.student_id,
    po.course_id,
    po.status,
    po.amount_paise,
    po.currency,
    po.created_at
  FROM public.payment_orders po
  WHERE po.status = 'created'
    AND (po.gateway_order_id IS NULL OR btrim(po.gateway_order_id) = '')
),
open_orders_with_captured_tx AS (
  SELECT
    po.id AS order_id,
    po.student_id,
    po.course_id,
    po.gateway_order_id,
    count(pt.id) AS captured_tx_count
  FROM public.payment_orders po
  JOIN public.payment_transactions pt
    ON pt.order_id = po.id
   AND pt.status = 'captured'
  WHERE po.status = 'created'
  GROUP BY po.id, po.student_id, po.course_id, po.gateway_order_id
),
status_summary AS (
  SELECT
    po.status,
    count(*) AS row_count
  FROM public.payment_orders po
  GROUP BY po.status
),
blank_idempotency_keys AS (
  SELECT po.id AS order_id
  FROM public.payment_orders po
  WHERE btrim(coalesce(po.idempotency_key, '')) = ''
),
existing_coordination_columns AS (
  SELECT count(*) AS column_count
  FROM information_schema.columns c
  WHERE c.table_schema = 'public'
    AND c.table_name = 'payment_orders'
    AND c.column_name IN ('receipt', 'gateway_status', 'reservation_expires_at', 'last_error_code')
),
existing_active_unique_index AS (
  SELECT EXISTS (
    SELECT 1
    FROM pg_indexes i
    WHERE i.schemaname = 'public'
      AND i.tablename = 'payment_orders'
      AND i.indexname = 'uq_payment_orders_active_student_course'
  ) AS exists_flag
)
SELECT jsonb_build_object(
  'migrationTarget', '20261226000003_bug007_order_coordination',
  'readyForMigration', (
    (SELECT count(*) FROM duplicate_open_orders) = 0
    AND (SELECT count(*) FROM blank_idempotency_keys) = 0
  ),
  'blockerCounts', jsonb_build_object(
    'duplicateActiveOpenGroups', (SELECT count(*) FROM duplicate_open_orders),
    'blankIdempotencyKeys', (SELECT count(*) FROM blank_idempotency_keys)
  ),
  'warningCounts', jsonb_build_object(
    'openOrdersMissingGatewayId', (SELECT count(*) FROM open_orders_missing_gateway_id),
    'openOrdersWithCapturedTx', (SELECT count(*) FROM open_orders_with_captured_tx)
  ),
  'alreadyApplied', jsonb_build_object(
    'coordinationColumnsPresent', (SELECT column_count FROM existing_coordination_columns),
    'activeUniqueIndexPresent', (SELECT exists_flag FROM existing_active_unique_index)
  ),
  'orderStatusSummary', coalesce(
    (SELECT jsonb_object_agg(status, row_count) FROM status_summary),
    '{}'::jsonb
  ),
  'duplicateActiveOpenOrders', coalesce(
    (
      SELECT jsonb_agg(
        jsonb_build_object(
          'studentId', student_id,
          'courseId', course_id,
          'openOrderCount', open_order_count,
          'orderIds', order_ids,
          'gatewayOrderIds', gateway_order_ids,
          'oldestCreatedAt', oldest_created_at,
          'newestCreatedAt', newest_created_at
        )
        ORDER BY oldest_created_at ASC
      )
      FROM duplicate_open_orders
    ),
    '[]'::jsonb
  ),
  'openOrdersMissingGatewayId', coalesce(
    (SELECT jsonb_agg(to_jsonb(t) ORDER BY t.created_at ASC) FROM open_orders_missing_gateway_id t),
    '[]'::jsonb
  ),
  'openOrdersWithCapturedTx', coalesce(
    (SELECT jsonb_agg(to_jsonb(t) ORDER BY t.order_id ASC) FROM open_orders_with_captured_tx t),
    '[]'::jsonb
  ),
  'blankIdempotencyKeys', coalesce(
    (SELECT jsonb_agg(order_id ORDER BY order_id ASC) FROM blank_idempotency_keys),
    '[]'::jsonb
  )
)::text;
