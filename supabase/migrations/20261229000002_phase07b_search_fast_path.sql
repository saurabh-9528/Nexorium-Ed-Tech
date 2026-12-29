-- ==============================================================================
-- Nexorium Ed Tech — Phase 07B: Fast-Path Exact AISHE Code & Filter Search
-- Migration: 20261229000002_phase07b_search_fast_path.sql
--
-- Purpose:
--   Eliminate sequential scans on exact AISHE code lookups and pure
--   filter-browse queries at 100k+ institution scale by splitting
--   public.search_colleges_ranked() into dedicated PL/pgSQL branches:
--     1. Exact AISHE code fast-path -> uses idx_colleges_aishe_code_lower (<5ms)
--     2. Pure filter/browse fast-path -> skips similarity()/unnest()
--     3. General 10-tier ranked text/alias/acronym/fuzzy search
--
--   Preserves identical signature, active-only restriction, zero artificial
--   partner boost, and zero exposure of private email domains/aliases/provenance.
-- ==============================================================================

BEGIN;

CREATE INDEX IF NOT EXISTS idx_colleges_active_state_cat_name
  ON public.colleges (lower(state), institution_category, name, id)
  WHERE is_active = true;

CREATE OR REPLACE FUNCTION public.search_colleges_ranked(
  p_q text DEFAULT NULL,
  p_state text DEFAULT NULL,
  p_district text DEFAULT NULL,
  p_city text DEFAULT NULL,
  p_category text DEFAULT NULL,
  p_institution_type text DEFAULT NULL,
  p_management_type text DEFAULT NULL,
  p_university_name text DEFAULT NULL,
  p_is_partner boolean DEFAULT NULL,
  p_limit integer DEFAULT 20,
  p_offset integer DEFAULT 0
)
RETURNS TABLE (
  id uuid,
  name text,
  normalized_name text,
  aishe_code character varying(32),
  university_name text,
  state text,
  district text,
  city text,
  is_partner boolean,
  is_active boolean,
  institution_category text,
  institution_type text,
  management_type text,
  university_aishe_code character varying(32),
  website_url text,
  establishment_year smallint,
  rank_score integer,
  sim_score real,
  total_count bigint
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_q_raw_lower text := NULLIF(btrim(lower(COALESCE(p_q, ''))), '');
  v_q_clean text := NULLIF(btrim(regexp_replace(lower(COALESCE(p_q, '')), '[^a-z0-9\s\-]+', ' ', 'g')), '');
  v_q_upper text := NULLIF(btrim(upper(COALESCE(p_q, ''))), '');
  v_state text := NULLIF(lower(btrim(COALESCE(p_state, ''))), '');
  v_district text := NULLIF(lower(btrim(COALESCE(p_district, ''))), '');
  v_city text := NULLIF(lower(btrim(COALESCE(p_city, ''))), '');
  v_category text := NULLIF(btrim(COALESCE(p_category, '')), '');
  v_inst_type text := NULLIF(lower(btrim(COALESCE(p_institution_type, ''))), '');
  v_mgmt_type text := NULLIF(lower(btrim(COALESCE(p_management_type, ''))), '');
  v_univ text := NULLIF(lower(btrim(COALESCE(p_university_name, ''))), '');
  v_lim integer := GREATEST(1, LEAST(50, COALESCE(p_limit, 20)));
  v_off integer := GREATEST(0, COALESCE(p_offset, 0));
  v_words text[];
BEGIN
  -- Branch 1: Exact AISHE code fast-path (pure B-tree lookup via idx_colleges_aishe_code_lower)
  IF v_q_raw_lower IS NOT NULL AND v_q_raw_lower ~ '^[cus]-[a-z0-9-]+$' THEN
    RETURN QUERY
    SELECT
      c.id,
      c.name,
      c.normalized_name,
      c.aishe_code,
      c.university_name,
      c.state,
      c.district,
      c.city,
      c.is_partner,
      c.is_active,
      c.institution_category,
      c.institution_type,
      c.management_type,
      c.university_aishe_code,
      c.website_url,
      c.establishment_year,
      10 AS rank_score,
      1.0::real AS sim_score,
      COUNT(*) OVER() AS total_count
    FROM public.colleges c
    WHERE c.is_active = true
      AND lower(c.aishe_code::text) = v_q_raw_lower
      AND (v_state IS NULL OR lower(c.state) = v_state)
      AND (v_district IS NULL OR lower(c.district) = v_district)
      AND (v_city IS NULL OR lower(COALESCE(c.city, '')) = v_city)
      AND (v_category IS NULL OR c.institution_category = v_category)
      AND (v_inst_type IS NULL OR lower(COALESCE(c.institution_type, '')) = v_inst_type)
      AND (v_mgmt_type IS NULL OR lower(COALESCE(c.management_type, '')) = v_mgmt_type)
      AND (v_univ IS NULL OR lower(COALESCE(c.university_name, '')) LIKE ('%' || v_univ || '%'))
      AND (p_is_partner IS NULL OR c.is_partner = p_is_partner)
    ORDER BY c.name ASC, c.id ASC
    LIMIT v_lim OFFSET v_off;
    RETURN;
  END IF;

  -- Branch 2: Pure filter/browse fast-path (no text search)
  IF v_q_raw_lower IS NULL THEN
    RETURN QUERY
    SELECT
      c.id,
      c.name,
      c.normalized_name,
      c.aishe_code,
      c.university_name,
      c.state,
      c.district,
      c.city,
      c.is_partner,
      c.is_active,
      c.institution_category,
      c.institution_type,
      c.management_type,
      c.university_aishe_code,
      c.website_url,
      c.establishment_year,
      100 AS rank_score,
      0.0::real AS sim_score,
      COUNT(*) OVER() AS total_count
    FROM public.colleges c
    WHERE c.is_active = true
      AND (v_state IS NULL OR lower(c.state) = v_state)
      AND (v_district IS NULL OR lower(c.district) = v_district)
      AND (v_city IS NULL OR lower(COALESCE(c.city, '')) = v_city)
      AND (v_category IS NULL OR c.institution_category = v_category)
      AND (v_inst_type IS NULL OR lower(COALESCE(c.institution_type, '')) = v_inst_type)
      AND (v_mgmt_type IS NULL OR lower(COALESCE(c.management_type, '')) = v_mgmt_type)
      AND (v_univ IS NULL OR lower(COALESCE(c.university_name, '')) LIKE ('%' || v_univ || '%'))
      AND (p_is_partner IS NULL OR c.is_partner = p_is_partner)
    ORDER BY c.name ASC, c.id ASC
    LIMIT v_lim OFFSET v_off;
    RETURN;
  END IF;

  -- Branch 3: Full 10-tier deterministic ranked text/alias/acronym/fuzzy search
  v_words := array_remove(regexp_split_to_array(COALESCE(v_q_clean, ''), '\s+'), '');

  RETURN QUERY
  SELECT
    f.id,
    f.name,
    f.normalized_name,
    f.aishe_code,
    f.university_name,
    f.state,
    f.district,
    f.city,
    f.is_partner,
    f.is_active,
    f.institution_category,
    f.institution_type,
    f.management_type,
    f.university_aishe_code,
    f.website_url,
    f.establishment_year,
    f.rank_score,
    f.sim_score,
    COUNT(*) OVER() AS total_count
  FROM (
    SELECT
      c.id,
      c.name,
      c.normalized_name,
      c.aishe_code,
      c.university_name,
      c.state,
      c.district,
      c.city,
      c.is_partner,
      c.is_active,
      c.institution_category,
      c.institution_type,
      c.management_type,
      c.university_aishe_code,
      c.website_url,
      c.establishment_year,
      CASE
        WHEN c.aishe_code IS NOT NULL AND lower(c.aishe_code::text) = v_q_raw_lower THEN 10
        WHEN lower(c.name) = v_q_raw_lower THEN 20
        WHEN EXISTS (SELECT 1 FROM unnest(c.verified_aliases) AS al WHERE lower(al) = v_q_raw_lower) THEN 30
        WHEN c.normalized_name = v_q_clean THEN 40
        WHEN v_q_clean IS NOT NULL AND c.normalized_name LIKE (v_q_clean || '%') THEN 50
        WHEN array_length(v_words, 1) >= 2 AND (
          SELECT bool_and(
            c.normalized_name LIKE ('%' || w || '%')
            OR lower(c.state) LIKE ('%' || w || '%')
            OR lower(c.district) LIKE ('%' || w || '%')
            OR lower(COALESCE(c.city, '')) LIKE ('%' || w || '%')
            OR lower(COALESCE(c.university_name, '')) LIKE ('%' || w || '%')
          ) FROM unnest(v_words) AS w
        ) THEN
          CASE
            WHEN (SELECT bool_and(c.normalized_name LIKE ('%' || w || '%')) FROM unnest(v_words) AS w) THEN 70
            ELSE 60
          END
        WHEN length(COALESCE(v_q_upper, '')) >= 2 AND v_q_upper = ANY(c.acronym_candidates) THEN 80
        WHEN v_q_clean IS NOT NULL AND (
          c.normalized_name LIKE ('%' || v_q_clean || '%')
          OR lower(COALESCE(c.university_name, '')) LIKE ('%' || v_q_clean || '%')
          OR lower(c.state) LIKE ('%' || v_q_clean || '%')
          OR lower(c.district) LIKE ('%' || v_q_clean || '%')
          OR lower(COALESCE(c.city, '')) LIKE ('%' || v_q_clean || '%')
          OR lower(COALESCE(c.aishe_code::text, '')) LIKE ('%' || v_q_raw_lower || '%')
        ) THEN 90
        ELSE 100
      END AS rank_score,
      CASE
        WHEN v_q_clean IS NULL THEN 0::real
        ELSE similarity(c.normalized_name, v_q_clean)
      END AS sim_score
    FROM public.colleges c
    WHERE c.is_active = true
      AND (v_state IS NULL OR lower(c.state) = v_state)
      AND (v_district IS NULL OR lower(c.district) = v_district)
      AND (v_city IS NULL OR lower(COALESCE(c.city, '')) = v_city)
      AND (v_category IS NULL OR c.institution_category = v_category)
      AND (v_inst_type IS NULL OR lower(COALESCE(c.institution_type, '')) = v_inst_type)
      AND (v_mgmt_type IS NULL OR lower(COALESCE(c.management_type, '')) = v_mgmt_type)
      AND (v_univ IS NULL OR lower(COALESCE(c.university_name, '')) LIKE ('%' || v_univ || '%'))
      AND (p_is_partner IS NULL OR c.is_partner = p_is_partner)
      AND (
        (c.aishe_code IS NOT NULL AND lower(c.aishe_code::text) = v_q_raw_lower)
        OR lower(c.name) = v_q_raw_lower
        OR EXISTS (SELECT 1 FROM unnest(c.verified_aliases) AS al WHERE lower(al) = v_q_raw_lower)
        OR (v_q_clean IS NOT NULL AND c.normalized_name LIKE ('%' || v_q_clean || '%'))
        OR (length(COALESCE(v_q_upper, '')) >= 2 AND v_q_upper = ANY(c.acronym_candidates))
        OR (v_q_clean IS NOT NULL AND (
          lower(COALESCE(c.university_name, '')) LIKE ('%' || v_q_clean || '%')
          OR lower(c.state) LIKE ('%' || v_q_clean || '%')
          OR lower(c.district) LIKE ('%' || v_q_clean || '%')
          OR lower(COALESCE(c.city, '')) LIKE ('%' || v_q_clean || '%')
          OR lower(COALESCE(c.aishe_code::text, '')) LIKE ('%' || v_q_raw_lower || '%')
        ))
        OR (array_length(v_words, 1) >= 2 AND (
          SELECT bool_and(
            c.normalized_name LIKE ('%' || w || '%')
            OR lower(c.state) LIKE ('%' || w || '%')
            OR lower(c.district) LIKE ('%' || w || '%')
            OR lower(COALESCE(c.city, '')) LIKE ('%' || w || '%')
            OR lower(COALESCE(c.university_name, '')) LIKE ('%' || w || '%')
          ) FROM unnest(v_words) AS w
        ))
        OR (length(COALESCE(v_q_clean, '')) >= 4 AND similarity(c.normalized_name, v_q_clean) >= 0.25)
      )
  ) f
  ORDER BY f.rank_score ASC, f.sim_score DESC, f.name ASC, f.id ASC
  LIMIT v_lim OFFSET v_off;
END;
$$;

REVOKE ALL ON FUNCTION public.search_colleges_ranked(text, text, text, text, text, text, text, text, boolean, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_colleges_ranked(text, text, text, text, text, text, text, text, boolean, integer, integer) TO service_role;

COMMIT;
