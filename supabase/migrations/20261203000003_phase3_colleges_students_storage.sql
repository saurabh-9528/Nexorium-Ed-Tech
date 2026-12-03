-- ==============================================================================
-- Nexorium Ed Tech — Phase 3: Colleges, Student Verification & Private Storage
-- Migration: 20261203000003_phase3_colleges_students_storage.sql
-- ==============================================================================

-- 1. Align Phase 1 tables with Phase 3 verification & roster workflows
ALTER TABLE public.college_addition_requests
  ADD COLUMN IF NOT EXISTS reviewer_notes text;

ALTER TABLE public.college_approved_students
  ALTER COLUMN full_name DROP NOT NULL,
  ALTER COLUMN degree DROP NOT NULL,
  ALTER COLUMN graduation_year DROP NOT NULL,
  ADD COLUMN IF NOT EXISTS academic_year smallint CHECK (academic_year BETWEEN 1 AND 6);

ALTER TABLE public.student_profiles
  DROP CONSTRAINT IF EXISTS student_profiles_verification_method_check;

ALTER TABLE public.student_profiles
  ADD CONSTRAINT student_profiles_verification_method_check CHECK (
    verification_method IN ('domain_email', 'approved_list', 'whitelist_match', 'document_review')
  );

-- Supporting search & deduplication indexes
CREATE INDEX IF NOT EXISTS idx_colleges_university_name
  ON public.colleges(university_name);

CREATE INDEX IF NOT EXISTS idx_colleges_active_partner
  ON public.colleges(is_active, is_partner);

-- 2. Private Supabase Storage Bucket for Student ID Proofs
INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'student-verification-docs',
  'student-verification-docs',
  false,
  5242880,
  ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['application/pdf', 'image/jpeg', 'image/png', 'image/webp'];

-- 3. Strict Storage RLS Policies on storage.objects
-- Students can INSERT and SELECT only under their own <user_id>/* prefix.
DROP POLICY IF EXISTS student_docs_insert_own ON storage.objects;
CREATE POLICY student_docs_insert_own ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'student-verification-docs'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS student_docs_select_own ON storage.objects;
CREATE POLICY student_docs_select_own ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'student-verification-docs'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

-- Platform & Super Admins can SELECT verification documents for review.
DROP POLICY IF EXISTS student_docs_select_platform_admin ON storage.objects;
CREATE POLICY student_docs_select_platform_admin ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'student-verification-docs'
    AND public.is_platform_or_super_admin()
  );

-- Partner College Admins can SELECT documents ONLY for students in their partner college.
DROP POLICY IF EXISTS student_docs_select_partner_college_admin ON storage.objects;
CREATE POLICY student_docs_select_partner_college_admin ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'student-verification-docs'
    AND EXISTS (
      SELECT 1
      FROM public.student_profiles sp
      WHERE sp.user_id::text = (storage.foldername(name))[1]
        AND sp.college_id IS NOT NULL
        AND sp.college_id = public.get_partner_college_admin_college_id()
    )
  );
