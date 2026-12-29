-- ==============================================================================
-- Nexorium Ed Tech — Phase 07: Advanced Ranked College Search & Indexes
-- Migration: 20261229000001_phase07_advanced_college_search.sql
--
-- Purpose:
--   1. Ensure pg_trgm extension is available for fuzzy institution search.
--   2. Add targeted B-tree and GIN indexes supporting 100k+ institution rows.
--   3. Create public.search_colleges_ranked() with deterministic 10-tier
--      relevance ranking (NO artificial partner boost), strict active-only
--      filtering, and NO exposure of private email domains, internal alias
--      arrays, or provenance metadata.
-- ==============================================================================

BEGIN;

CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- Additional search & filter indexes (safe IF NOT EXISTS)
CREATE INDEX IF NOT EXISTS idx_colleges_state_lower
  ON public.colleges (lower(state)) WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_colleges_district_lower
  ON public.colleges (lower(district)) WHERE is_active = true;

CREATE INDEX IF NOT EXISTS idx_colleges_city_lower
  ON public.colleges (lower(city)) WHERE is_active = true AND city IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_colleges_institution_type
  ON public.colleges (lower(institution_type)) WHERE is_active = true AND institution_type IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_colleges_management_type
  ON public.colleges (lower(management_type)) WHERE is_active = true AND management_type IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_colleges_verified_aliases_gin
  ON public.colleges USING gin (verified_aliases);

CREATE INDEX IF NOT EXISTS idx_colleges_acronym_candidates_gin
  ON public.colleges USING gin (acronym_candidates);

-- Deterministic ranked public college search RPC.
-- NOTE: Does NOT expose allowed_email_domains, verified_aliases,
-- acronym_candidates, or internal import/curation fields.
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
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  WITH params AS (
    SELECT
      NULLIF(btrim(regexp_replace(lower(COALESCE(p_q, '')), '[^a-z0-9\s\-]+', ' ', 'g')), '') AS q_clean,
      NULLIF(btrim(lower(COALESCE(p_q, ''))), '') AS q_raw_lower,
      NULLIF(btrim(upper(COALESCE(p_q, ''))), '') AS q_upper,
      GREATEST(1, LEAST(50, COALESCE(p_limit, 20))) AS lim,
      GREATEST(0, COALESCE(p_offset, 0)) AS off
  ),
  tokens AS (
    SELECT array_remove(regexp_split_to_array(p.q_clean, '\s+'), '') AS words
    FROM params p
  ),
  filtered AS (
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
        WHEN p.q_raw_lower IS NULL THEN 100
        WHEN c.aishe_code IS NOT NULL AND lower(c.aishe_code::text) = p.q_raw_lower THEN 10
        WHEN lower(c.name) = p.q_raw_lower THEN 20
        WHEN EXISTS (SELECT 1 FROM unnest(c.verified_aliases) AS al WHERE lower(al) = p.q_raw_lower) THEN 30
        WHEN c.normalized_name = p.q_clean THEN 40
        WHEN p.q_clean IS NOT NULL AND c.normalized_name LIKE (p.q_clean || '%') THEN 50
        WHEN array_length(t.words, 1) >= 2 AND (
          SELECT bool_and(
            c.normalized_name LIKE ('%' || w || '%')
            OR lower(c.state) LIKE ('%' || w || '%')
            OR lower(c.district) LIKE ('%' || w || '%')
            OR lower(COALESCE(c.city, '')) LIKE ('%' || w || '%')
            OR lower(COALESCE(c.university_name, '')) LIKE ('%' || w || '%')
          ) FROM unnest(t.words) AS w
        ) THEN
          CASE
            WHEN (
              SELECT bool_and(c.normalized_name LIKE ('%' || w || '%'))
              FROM unnest(t.words) AS w
            ) THEN 70
            ELSE 60
          END
        WHEN length(COALESCE(p.q_upper, '')) >= 2 AND p.q_upper = ANY(c.acronym_candidates) THEN 80
        WHEN p.q_clean IS NOT NULL AND (
          c.normalized_name LIKE ('%' || p.q_clean || '%')
          OR lower(COALESCE(c.university_name, '')) LIKE ('%' || p.q_clean || '%')
          OR lower(c.state) LIKE ('%' || p.q_clean || '%')
          OR lower(c.district) LIKE ('%' || p.q_clean || '%')
          OR lower(COALESCE(c.city, '')) LIKE ('%' || p.q_clean || '%')
          OR lower(COALESCE(c.aishe_code::text, '')) LIKE ('%' || p.q_raw_lower || '%')
        ) THEN 90
        ELSE 100
      END AS rank_score,
      CASE
        WHEN p.q_clean IS NULL THEN 0::real
        ELSE similarity(c.normalized_name, p.q_clean)
      END AS sim_score
    FROM public.colleges c
    CROSS JOIN params p
    CROSS JOIN tokens t
    WHERE c.is_active = true
      AND (p_state IS NULL OR btrim(p_state) = '' OR lower(c.state) = lower(btrim(p_state)))
      AND (p_district IS NULL OR btrim(p_district) = '' OR lower(c.district) = lower(btrim(p_district)))
      AND (p_city IS NULL OR btrim(p_city) = '' OR lower(COALESCE(c.city, '')) = lower(btrim(p_city)))
      AND (p_category IS NULL OR btrim(p_category) = '' OR c.institution_category = btrim(p_category))
      AND (p_institution_type IS NULL OR btrim(p_institution_type) = '' OR lower(COALESCE(c.institution_type, '')) = lower(btrim(p_institution_type)))
      AND (p_management_type IS NULL OR btrim(p_management_type) = '' OR lower(COALESCE(c.management_type, '')) = lower(btrim(p_management_type)))
      AND (p_university_name IS NULL OR btrim(p_university_name) = '' OR lower(COALESCE(c.university_name, '')) LIKE ('%' || lower(btrim(p_university_name)) || '%'))
      AND (p_is_partner IS NULL OR c.is_partner = p_is_partner)
      AND (
        p.q_raw_lower IS NULL
        OR (c.aishe_code IS NOT NULL AND lower(c.aishe_code::text) = p.q_raw_lower)
        OR lower(c.name) = p.q_raw_lower
        OR EXISTS (SELECT 1 FROM unnest(c.verified_aliases) AS al WHERE lower(al) = p.q_raw_lower)
        OR (p.q_clean IS NOT NULL AND c.normalized_name LIKE ('%' || p.q_clean || '%'))
        OR (length(COALESCE(p.q_upper, '')) >= 2 AND p.q_upper = ANY(c.acronym_candidates))
        OR (p.q_clean IS NOT NULL AND (
          lower(COALESCE(c.university_name, '')) LIKE ('%' || p.q_clean || '%')
          OR lower(c.state) LIKE ('%' || p.q_clean || '%')
          OR lower(c.district) LIKE ('%' || p.q_clean || '%')
          OR lower(COALESCE(c.city, '')) LIKE ('%' || p.q_clean || '%')
          OR lower(COALESCE(c.aishe_code::text, '')) LIKE ('%' || p.q_raw_lower || '%')
        ))
        OR (array_length(t.words, 1) >= 2 AND (
          SELECT bool_and(
            c.normalized_name LIKE ('%' || w || '%')
            OR lower(c.state) LIKE ('%' || w || '%')
            OR lower(c.district) LIKE ('%' || w || '%')
            OR lower(COALESCE(c.city, '')) LIKE ('%' || w || '%')
            OR lower(COALESCE(c.university_name, '')) LIKE ('%' || w || '%')
          ) FROM unnest(t.words) AS w
        ))
        OR (length(COALESCE(p.q_clean, '')) >= 4 AND similarity(c.normalized_name, p.q_clean) >= 0.25)
      )
  )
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
  FROM filtered f
  CROSS JOIN params p
  ORDER BY f.rank_score ASC, f.sim_score DESC, f.name ASC, f.id ASC
  LIMIT (SELECT lim FROM params)
  OFFSET (SELECT off FROM params);
$$;

REVOKE ALL ON FUNCTION public.search_colleges_ranked(text, text, text, text, text, text, text, text, boolean, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.search_colleges_ranked(text, text, text, text, text, text, text, text, boolean, integer, integer) TO service_role;

COMMIT;
