-- ==============================================================================
-- Nexorium Ed Tech — Phase 03B: Standalone Institution Student Compatibility
-- Migration: 20261227000004_phase03b_student_standalone_compat.sql
--
-- Forward-only additive migration allowing student_profiles.university_name
-- to be NULL for students enrolled at standalone institutions (where
-- public.colleges.university_name is NULL).
--
-- Preserves all 17 existing migrations, RLS policies, student verification
-- rules, and existing student records.
-- ==============================================================================

BEGIN;

ALTER TABLE public.student_profiles
  ALTER COLUMN university_name DROP NOT NULL;

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conname = 'chk_student_profiles_university_name_non_empty'
      AND conrelid = 'public.student_profiles'::regclass
  ) THEN
    ALTER TABLE public.student_profiles
      ADD CONSTRAINT chk_student_profiles_university_name_non_empty
      CHECK (university_name IS NULL OR btrim(university_name) <> '');
  END IF;
END;
$$;

COMMIT;
