-- ==============================================================================
-- Nexorium Ed Tech — Phase 03: Institution Database Schema Upgrade
-- Migration: 20261227000003_phase03_institution_schema_upgrade.sql
--
-- Forward-only additive migration preserving all 16 existing migrations,
-- existing UUID primary keys, foreign keys, partnerships, student profiles,
-- college approval RPCs, and RLS policies.
--
-- Does NOT import any AISHE records.
-- ==============================================================================

BEGIN;

-- 1. Enable trigram extension for scalable partial/fuzzy directory search.
CREATE EXTENSION IF NOT EXISTS pg_trgm;

-- 2. Allow legitimate NULL university affiliations (e.g. Standalone institutions).
ALTER TABLE public.colleges
  ALTER COLUMN university_name DROP NOT NULL;

-- 3. Add institution classification, provenance, and search-prep columns.
ALTER TABLE public.colleges
  ADD COLUMN IF NOT EXISTS institution_category text NOT NULL DEFAULT 'college',
  ADD COLUMN IF NOT EXISTS institution_type text,
  ADD COLUMN IF NOT EXISTS management_type text,
  ADD COLUMN IF NOT EXISTS university_aishe_code varchar(32),
  ADD COLUMN IF NOT EXISTS university_type text,
  ADD COLUMN IF NOT EXISTS website_url text,
  ADD COLUMN IF NOT EXISTS establishment_year smallint,
  ADD COLUMN IF NOT EXISTS location_type text,
  ADD COLUMN IF NOT EXISTS pin_code varchar(10),
  ADD COLUMN IF NOT EXISTS acronym_candidates text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS verified_aliases text[] NOT NULL DEFAULT '{}',
  ADD COLUMN IF NOT EXISTS source_name text,
  ADD COLUMN IF NOT EXISTS source_export_date date,
  ADD COLUMN IF NOT EXISTS source_record_identifier text,
  ADD COLUMN IF NOT EXISTS last_imported_at timestamptz,
  ADD COLUMN IF NOT EXISTS is_manually_curated boolean NOT NULL DEFAULT false;

-- 4. Protect any pre-existing records created prior to bulk imports.
UPDATE public.colleges
SET is_manually_curated = true
WHERE source_name IS NULL
  AND last_imported_at IS NULL
  AND is_manually_curated = false;

-- 5. Add safe data-integrity constraints (no uniqueness constraint on name).
DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_colleges_name_non_empty'
      AND conrelid = 'public.colleges'::regclass
  ) THEN
    ALTER TABLE public.colleges
      ADD CONSTRAINT chk_colleges_name_non_empty
      CHECK (btrim(name) <> '');
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_colleges_category'
      AND conrelid = 'public.colleges'::regclass
  ) THEN
    ALTER TABLE public.colleges
      ADD CONSTRAINT chk_colleges_category
      CHECK (institution_category IN ('college', 'university', 'standalone'));
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_colleges_establishment_year'
      AND conrelid = 'public.colleges'::regclass
  ) THEN
    ALTER TABLE public.colleges
      ADD CONSTRAINT chk_colleges_establishment_year
      CHECK (establishment_year IS NULL OR establishment_year BETWEEN 1500 AND 2100);
  END IF;

  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_colleges_aishe_code_non_empty'
      AND conrelid = 'public.colleges'::regclass
  ) THEN
    ALTER TABLE public.colleges
      ADD CONSTRAINT chk_colleges_aishe_code_non_empty
      CHECK (aishe_code IS NULL OR btrim(aishe_code) <> '');
  END IF;
END;
$$;

-- 6. Search & filtering indexes aligned with ~75k-200k+ institution scale.
CREATE INDEX IF NOT EXISTS idx_colleges_category_active
  ON public.colleges(institution_category, is_active);

CREATE INDEX IF NOT EXISTS idx_colleges_aishe_code_lower
  ON public.colleges(lower(aishe_code))
  WHERE aishe_code IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_colleges_normalized_name_trgm
  ON public.colleges USING gin (normalized_name gin_trgm_ops);

CREATE INDEX IF NOT EXISTS idx_colleges_university_name_trgm
  ON public.colleges USING gin (lower(university_name) gin_trgm_ops)
  WHERE university_name IS NOT NULL;

COMMIT;
