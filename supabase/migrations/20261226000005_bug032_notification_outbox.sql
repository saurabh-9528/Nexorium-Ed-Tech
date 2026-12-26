-- ==============================================================================
-- Nexorium Ed Tech — Phase 2 (P2-T07-F1 / BUG-032): Notification Outbox
-- Migration: 20261226000005_bug032_notification_outbox.sql
--
-- Forward-only additive migration. Preserves all existing tables, rows,
-- historical migrations, and RLS policies. Service-role access only.
-- ==============================================================================

CREATE TABLE IF NOT EXISTS public.notification_outbox (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  event_type text NOT NULL,
  recipient_user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  delivery_channel text NOT NULL CHECK (delivery_channel IN ('in_app', 'email')),
  template_key text NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  idempotency_key text NOT NULL,
  delivery_status text NOT NULL DEFAULT 'pending' CHECK (
    delivery_status IN ('pending', 'processing', 'accepted', 'skipped', 'retry_scheduled', 'failed')
  ),
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count >= 0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK (max_attempts >= 1),
  next_attempt_at timestamptz NOT NULL DEFAULT now(),
  locked_until timestamptz,
  processing_token uuid,
  processed_at timestamptz,
  provider_message_id text,
  last_error_code text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_notification_outbox_idempotency UNIQUE (idempotency_key)
);

CREATE INDEX IF NOT EXISTS idx_notification_outbox_due
  ON public.notification_outbox (delivery_status, next_attempt_at)
  WHERE delivery_status IN ('pending', 'retry_scheduled', 'processing');

CREATE INDEX IF NOT EXISTS idx_notification_outbox_recipient
  ON public.notification_outbox (recipient_user_id, created_at DESC);

DROP TRIGGER IF EXISTS trg_notification_outbox_updated_at ON public.notification_outbox;
CREATE TRIGGER trg_notification_outbox_updated_at
  BEFORE UPDATE ON public.notification_outbox
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

ALTER TABLE public.notification_outbox ENABLE ROW LEVEL SECURITY;

-- Service-role only: no anon/authenticated policies created intentionally.

CREATE OR REPLACE FUNCTION public.claim_notification_outbox_batch(
  p_batch_size integer DEFAULT 20,
  p_lease_seconds integer DEFAULT 60
)
RETURNS SETOF public.notification_outbox
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_limit integer := GREATEST(1, LEAST(COALESCE(p_batch_size, 20), 100));
  v_lease integer := GREATEST(5, LEAST(COALESCE(p_lease_seconds, 60), 600));
BEGIN
  RETURN QUERY
  WITH due AS (
    SELECT o.id
    FROM public.notification_outbox o
    WHERE (
      o.delivery_status IN ('pending', 'retry_scheduled')
      AND o.next_attempt_at <= now()
    ) OR (
      o.delivery_status = 'processing'
      AND o.locked_until IS NOT NULL
      AND o.locked_until <= now()
    )
    ORDER BY o.next_attempt_at ASC, o.created_at ASC
    LIMIT v_limit
    FOR UPDATE SKIP LOCKED
  )
  UPDATE public.notification_outbox o
  SET delivery_status = 'processing',
      attempt_count = o.attempt_count + 1,
      locked_until = now() + make_interval(secs => v_lease),
      processing_token = gen_random_uuid(),
      updated_at = now()
  FROM due
  WHERE o.id = due.id
  RETURNING o.*;
END;
$$;

REVOKE ALL ON FUNCTION public.claim_notification_outbox_batch(integer, integer)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.claim_notification_outbox_batch(integer, integer)
  TO service_role;
