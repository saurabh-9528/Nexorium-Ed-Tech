-- ==============================================================================
-- Nexorium Ed Tech — Batch 03 (BUG-049): Atomic College Addition Approval
-- Migration: 20261227000002_batch03_atomic_college_approval.sql
--
-- Forward-only additive migration. Preserves all 15 existing migrations,
-- existing colleges, requests, student associations, and RLS policies.
-- ==============================================================================

CREATE OR REPLACE FUNCTION public.approve_college_addition_request(
  p_request_id uuid,
  p_reviewed_by uuid,
  p_is_partner boolean DEFAULT false,
  p_email_domain text DEFAULT NULL,
  p_reviewer_notes text DEFAULT NULL
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
  v_req public.college_addition_requests%ROWTYPE;
  v_normalized_name text;
  v_college_id uuid;
  v_reused boolean := false;
  v_domains text[] := '{}';
BEGIN
  IF p_request_id IS NULL OR p_reviewed_by IS NULL THEN
    RETURN jsonb_build_object('outcome', 'invalid_payload');
  END IF;

  -- Lock the pending request row to serialize concurrent approval/rejection attempts.
  SELECT *
  INTO v_req
  FROM public.college_addition_requests
  WHERE id = p_request_id
  FOR UPDATE;

  IF NOT FOUND THEN
    RETURN jsonb_build_object('outcome', 'not_found');
  END IF;

  IF v_req.status <> 'pending' THEN
    RETURN jsonb_build_object(
      'outcome', 'already_processed',
      'currentStatus', v_req.status,
      'resolvedCollegeId', v_req.resolved_college_id
    );
  END IF;

  v_normalized_name := lower(regexp_replace(btrim(v_req.proposed_name), '\s+', ' ', 'g'));

  -- Check if an identical college already exists (by normalized name + state + district or AISHE code).
  SELECT c.id
  INTO v_college_id
  FROM public.colleges c
  WHERE (
    c.normalized_name = v_normalized_name
    AND lower(c.state) = lower(btrim(v_req.state))
    AND lower(c.district) = lower(btrim(v_req.district))
  )
  OR (
    v_req.aishe_code IS NOT NULL
    AND c.aishe_code = v_req.aishe_code
  )
  ORDER BY c.is_active DESC, c.created_at ASC
  LIMIT 1;

  IF v_college_id IS NOT NULL THEN
    v_reused := true;
  ELSE
    IF p_email_domain IS NOT NULL AND btrim(p_email_domain) <> '' THEN
      v_domains := ARRAY[lower(btrim(p_email_domain))];
    END IF;

    INSERT INTO public.colleges (
      name,
      normalized_name,
      aishe_code,
      university_name,
      state,
      district,
      is_partner,
      allowed_email_domains,
      is_active
    )
    VALUES (
      btrim(v_req.proposed_name),
      v_normalized_name,
      v_req.aishe_code,
      btrim(v_req.university_name),
      btrim(v_req.state),
      btrim(v_req.district),
      COALESCE(p_is_partner, false),
      v_domains,
      true
    )
    RETURNING id INTO v_college_id;
  END IF;

  UPDATE public.college_addition_requests
  SET status = 'approved',
      resolved_college_id = v_college_id,
      reviewed_by = p_reviewed_by,
      reviewer_notes = p_reviewer_notes,
      rejection_reason = NULL,
      updated_at = now()
  WHERE id = p_request_id
  RETURNING * INTO v_req;

  -- Preserve and link any student profile awaiting this unlisted college request.
  UPDATE public.student_profiles
  SET college_id = v_college_id,
      updated_at = now()
  WHERE college_addition_request_id = p_request_id
    AND college_id IS NULL;

  RETURN jsonb_build_object(
    'outcome', 'approved',
    'collegeId', v_college_id,
    'reusedExisting', v_reused,
    'request', jsonb_build_object(
      'id', v_req.id,
      'requested_by', v_req.requested_by,
      'proposed_name', v_req.proposed_name,
      'university_name', v_req.university_name,
      'state', v_req.state,
      'district', v_req.district,
      'website_url', v_req.website_url,
      'aishe_code', v_req.aishe_code,
      'status', v_req.status,
      'resolved_college_id', v_req.resolved_college_id,
      'reviewed_by', v_req.reviewed_by,
      'reviewer_notes', v_req.reviewer_notes,
      'rejection_reason', v_req.rejection_reason,
      'created_at', v_req.created_at,
      'updated_at', v_req.updated_at
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.approve_college_addition_request(uuid, uuid, boolean, text, text)
  FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_college_addition_request(uuid, uuid, boolean, text, text)
  TO service_role;
