-- ==============================================================================
-- Nexorium Ed Tech — Phase 2 (P2-T07-F1-C2 / BUG-032): Bounded Event Recipients
-- Migration: 20261226000007_bug032_event_recipients.sql
--
-- Forward-only additive migration. Preserves all historical migrations,
-- existing notification_outbox rows, notifications, financial records,
-- enrollments, assignments, grades, and lesson progress.
-- Adds least-privilege service_role-only recipient resolution RPCs for
-- bounded, tenant-scoped business event fan-out.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.list_notification_recipients_by_role(
  p_roles text[],
  p_college_id uuid DEFAULT NULL,
  p_limit integer DEFAULT 100,
  p_offset integer DEFAULT 0
)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT DISTINCT ur.user_id
  FROM public.user_roles ur
  INNER JOIN public.profiles p ON p.id = ur.user_id
  WHERE ur.role = ANY(COALESCE(p_roles, ARRAY[]::text[]))
    AND p.is_active = true
    AND p.account_status IS DISTINCT FROM 'suspended'
    AND (
      ur.role IN ('super_admin', 'platform_admin')
      OR (
        ur.role = 'college_admin'
        AND p_college_id IS NOT NULL
        AND ur.college_id = p_college_id
      )
      OR (
        ur.role NOT IN ('super_admin', 'platform_admin', 'college_admin')
        AND (p_college_id IS NULL OR ur.college_id = p_college_id)
      )
    )
  ORDER BY ur.user_id ASC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 100), 100))
  OFFSET GREATEST(0, COALESCE(p_offset, 0));
$$;

CREATE OR REPLACE FUNCTION public.list_course_enrolled_student_ids(
  p_course_id uuid,
  p_limit integer DEFAULT 100,
  p_offset integer DEFAULT 0
)
RETURNS SETOF uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
  SELECT DISTINCT e.student_id
  FROM public.enrollments e
  INNER JOIN public.profiles p ON p.id = e.student_id
  WHERE e.course_id = p_course_id
    AND e.status IN ('active', 'completed')
    AND p.is_active = true
    AND p.account_status IS DISTINCT FROM 'suspended'
  ORDER BY e.student_id ASC
  LIMIT GREATEST(1, LEAST(COALESCE(p_limit, 100), 100))
  OFFSET GREATEST(0, COALESCE(p_offset, 0));
$$;

DO $$
DECLARE f regprocedure;
BEGIN
  FOREACH f IN ARRAY ARRAY[
    'public.list_notification_recipients_by_role(text[],uuid,integer,integer)'::regprocedure,
    'public.list_course_enrolled_student_ids(uuid,integer,integer)'::regprocedure
  ] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', f);
  END LOOP;
END $$;
