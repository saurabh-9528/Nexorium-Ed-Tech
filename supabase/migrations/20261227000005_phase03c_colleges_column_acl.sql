-- ==============================================================================
-- Nexorium Ed Tech — Phase 03C: Institution Directory Column-Level Access Control
-- Migration: 20261227000005_phase03c_colleges_column_acl.sql
--
-- Forward-only least-privilege ACL hardening for public.colleges:
--   - Revokes broad table-level privileges from PUBLIC, anon, and authenticated.
--   - Grants explicit column-level SELECT only for public directory/onboarding fields.
--   - Restricts internal provenance, curation, alias, and domain-allowlist columns
--     and all write operations to service_role (and SECURITY DEFINER RPCs).
--
-- Preserves all 18 existing migrations, RLS policies, foreign keys, and RPCs.
-- ==============================================================================

BEGIN;

REVOKE ALL ON TABLE public.colleges FROM PUBLIC;
REVOKE ALL ON TABLE public.colleges FROM anon;
REVOKE ALL ON TABLE public.colleges FROM authenticated;

GRANT SELECT (
  id,
  name,
  normalized_name,
  aishe_code,
  university_name,
  state,
  district,
  city,
  is_partner,
  is_active,
  institution_category,
  institution_type,
  management_type,
  university_aishe_code,
  university_type,
  website_url,
  establishment_year,
  location_type,
  pin_code
) ON TABLE public.colleges TO anon, authenticated;

GRANT ALL ON TABLE public.colleges TO service_role;

COMMIT;
