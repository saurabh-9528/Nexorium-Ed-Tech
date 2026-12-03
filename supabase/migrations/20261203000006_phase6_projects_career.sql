-- ==============================================================================
-- Nexorium Ed Tech — Phase 6: Projects, Internships & Placements
-- Migration: 20261203000006_phase6_projects_career.sql
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Tables
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.projects (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  description text NOT NULL,
  domain text NOT NULL,
  difficulty text NOT NULL DEFAULT 'intermediate' CHECK (
    difficulty IN ('beginner', 'intermediate', 'advanced')
  ),
  max_team_size integer NOT NULL DEFAULT 4 CHECK (max_team_size BETWEEN 1 AND 10),
  mentor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  course_id uuid REFERENCES public.courses(id) ON DELETE SET NULL,
  status text NOT NULL DEFAULT 'open' CHECK (
    status IN ('open', 'in_progress', 'completed', 'archived')
  ),
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_projects_status_domain ON public.projects(status, domain);
CREATE INDEX IF NOT EXISTS idx_projects_mentor_id ON public.projects(mentor_id);

DROP TRIGGER IF EXISTS trg_projects_updated_at ON public.projects;
CREATE TRIGGER trg_projects_updated_at
  BEFORE UPDATE ON public.projects
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.project_members (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role_in_team text NOT NULL DEFAULT 'member' CHECK (
    role_in_team IN ('lead', 'member')
  ),
  joined_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_project_members_project_student UNIQUE (project_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_project_members_student_id
  ON public.project_members(student_id);

CREATE TABLE IF NOT EXISTS public.project_milestones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  title text NOT NULL,
  description text NOT NULL,
  due_at timestamptz,
  submission_url text,
  status text NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'submitted', 'approved', 'changes_requested')
  ),
  mentor_feedback text,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_project_milestones_project_id
  ON public.project_milestones(project_id);

DROP TRIGGER IF EXISTS trg_project_milestones_updated_at ON public.project_milestones;
CREATE TRIGGER trg_project_milestones_updated_at
  BEFORE UPDATE ON public.project_milestones
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.opportunities (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_type text NOT NULL CHECK (
    opportunity_type IN ('internship', 'placement')
  ),
  partner_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  organization_name text NOT NULL,
  title text NOT NULL,
  description text NOT NULL,
  location_mode text NOT NULL CHECK (
    location_mode IN ('remote', 'onsite', 'hybrid')
  ),
  location text,
  stipend_or_ctc_text text NOT NULL,
  target_college_id uuid REFERENCES public.colleges(id) ON DELETE SET NULL,
  allowed_degrees text[] NOT NULL DEFAULT '{}',
  min_academic_year integer NOT NULL DEFAULT 1 CHECK (min_academic_year BETWEEN 1 AND 6),
  application_deadline timestamptz NOT NULL,
  status text NOT NULL DEFAULT 'open' CHECK (
    status IN ('draft', 'open', 'closed', 'filled')
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_opportunities_type_status
  ON public.opportunities(opportunity_type, status);
CREATE INDEX IF NOT EXISTS idx_opportunities_partner_id
  ON public.opportunities(partner_id);
CREATE INDEX IF NOT EXISTS idx_opportunities_target_college
  ON public.opportunities(target_college_id);

DROP TRIGGER IF EXISTS trg_opportunities_updated_at ON public.opportunities;
CREATE TRIGGER trg_opportunities_updated_at
  BEFORE UPDATE ON public.opportunities
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.opportunity_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  opportunity_id uuid NOT NULL REFERENCES public.opportunities(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  resume_storage_path text NOT NULL,
  cover_note text,
  status text NOT NULL DEFAULT 'applied' CHECK (
    status IN ('applied', 'shortlisted', 'interviewing', 'offered', 'rejected', 'withdrawn')
  ),
  partner_notes text,
  applied_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_opportunity_applications_opp_student UNIQUE (opportunity_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_opp_applications_opp_status
  ON public.opportunity_applications(opportunity_id, status);
CREATE INDEX IF NOT EXISTS idx_opp_applications_student_id
  ON public.opportunity_applications(student_id);

DROP TRIGGER IF EXISTS trg_opp_applications_updated_at ON public.opportunity_applications;
CREATE TRIGGER trg_opp_applications_updated_at
  BEFORE UPDATE ON public.opportunity_applications
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ------------------------------------------------------------------------------
-- 2. Protection Triggers
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.protect_milestone_review_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_mentor_id uuid;
BEGIN
  SELECT p.mentor_id INTO v_mentor_id
  FROM public.projects p
  WHERE p.id = NEW.project_id;

  IF auth.uid() IS NOT NULL
     AND NOT public.is_platform_or_super_admin()
     AND auth.uid() IS DISTINCT FROM v_mentor_id
     AND NOT public.has_role('instructor') THEN
    IF NEW.mentor_feedback IS DISTINCT FROM OLD.mentor_feedback
       OR NEW.reviewed_by IS DISTINCT FROM OLD.reviewed_by
       OR (NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('approved', 'changes_requested')) THEN
      RAISE EXCEPTION 'Only assigned mentors, instructors, or admins can review milestones.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_milestone_review ON public.project_milestones;
CREATE TRIGGER trg_protect_milestone_review
  BEFORE UPDATE ON public.project_milestones
  FOR EACH ROW EXECUTE FUNCTION public.protect_milestone_review_fields();

CREATE OR REPLACE FUNCTION public.protect_application_status_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_partner_id uuid;
BEGIN
  SELECT o.partner_id INTO v_partner_id
  FROM public.opportunities o
  WHERE o.id = NEW.opportunity_id;

  IF auth.uid() IS NOT NULL
     AND NOT public.is_platform_or_super_admin()
     AND auth.uid() IS DISTINCT FROM v_partner_id THEN
    IF NEW.partner_notes IS DISTINCT FROM OLD.partner_notes
       OR (NEW.status IS DISTINCT FROM OLD.status AND NEW.status IN ('shortlisted', 'interviewing', 'offered', 'rejected')) THEN
      RAISE EXCEPTION 'Students cannot self-modify partner application statuses.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_application_status ON public.opportunity_applications;
CREATE TRIGGER trg_protect_application_status
  BEFORE UPDATE ON public.opportunity_applications
  FOR EACH ROW EXECUTE FUNCTION public.protect_application_status_fields();

-- ------------------------------------------------------------------------------
-- 3. Enable Row Level Security (RLS) on ALL 5 Phase 6 Tables
-- ------------------------------------------------------------------------------

ALTER TABLE public.projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.project_milestones ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opportunities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.opportunity_applications ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- 4. Least-Privilege RLS Policies
-- ------------------------------------------------------------------------------

-- 4.1 projects
DROP POLICY IF EXISTS projects_select_visible ON public.projects;
CREATE POLICY projects_select_visible ON public.projects
  FOR SELECT USING (
    status IN ('open', 'in_progress', 'completed')
    OR mentor_id = auth.uid()
    OR created_by = auth.uid()
    OR public.is_platform_or_super_admin()
  );

DROP POLICY IF EXISTS projects_manage_staff ON public.projects;
CREATE POLICY projects_manage_staff ON public.projects
  FOR ALL USING (
    public.is_platform_or_super_admin()
    OR mentor_id = auth.uid()
    OR created_by = auth.uid()
  )
  WITH CHECK (
    public.is_platform_or_super_admin()
    OR public.has_role('mentor')
    OR public.has_role('instructor')
  );

-- 4.2 project_members
DROP POLICY IF EXISTS project_members_select_auth ON public.project_members;
CREATE POLICY project_members_select_auth ON public.project_members
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS project_members_insert_own ON public.project_members;
CREATE POLICY project_members_insert_own ON public.project_members
  FOR INSERT WITH CHECK (student_id = auth.uid());

-- 4.3 project_milestones
DROP POLICY IF EXISTS project_milestones_select_auth ON public.project_milestones;
CREATE POLICY project_milestones_select_auth ON public.project_milestones
  FOR SELECT USING (auth.uid() IS NOT NULL);

DROP POLICY IF EXISTS project_milestones_member_submit ON public.project_milestones;
CREATE POLICY project_milestones_member_submit ON public.project_milestones
  FOR UPDATE USING (
    EXISTS (
      SELECT 1 FROM public.project_members pm
      WHERE pm.project_id = project_milestones.project_id
        AND pm.student_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.projects p
      WHERE p.id = project_milestones.project_id
        AND (p.mentor_id = auth.uid() OR public.is_platform_or_super_admin())
    )
  );

-- 4.4 opportunities
DROP POLICY IF EXISTS opportunities_select_visible ON public.opportunities;
CREATE POLICY opportunities_select_visible ON public.opportunities
  FOR SELECT USING (
    status = 'open'
    OR partner_id = auth.uid()
    OR public.is_platform_or_super_admin()
    OR (target_college_id IS NOT NULL AND target_college_id = public.get_partner_college_admin_college_id())
  );

DROP POLICY IF EXISTS opportunities_partner_manage ON public.opportunities;
CREATE POLICY opportunities_partner_manage ON public.opportunities
  FOR ALL USING (
    (public.has_role('partner') AND partner_id = auth.uid())
    OR public.is_platform_or_super_admin()
  )
  WITH CHECK (
    (public.has_role('partner') AND partner_id = auth.uid())
    OR public.is_platform_or_super_admin()
  );

-- 4.5 opportunity_applications
DROP POLICY IF EXISTS opp_applications_select_scoped ON public.opportunity_applications;
CREATE POLICY opp_applications_select_scoped ON public.opportunity_applications
  FOR SELECT USING (
    student_id = auth.uid()
    OR public.is_platform_or_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.opportunities o
      WHERE o.id = opportunity_applications.opportunity_id
        AND o.partner_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.student_profiles sp
      WHERE sp.user_id = opportunity_applications.student_id
        AND sp.college_id = public.get_partner_college_admin_college_id()
    )
  );

DROP POLICY IF EXISTS opp_applications_student_insert ON public.opportunity_applications;
CREATE POLICY opp_applications_student_insert ON public.opportunity_applications
  FOR INSERT WITH CHECK (
    student_id = auth.uid()
    AND status = 'applied'
    AND EXISTS (
      SELECT 1 FROM public.student_profiles sp
      WHERE sp.user_id = auth.uid()
        AND sp.verification_status = 'verified'
    )
  );

DROP POLICY IF EXISTS opp_applications_partner_update ON public.opportunity_applications;
CREATE POLICY opp_applications_partner_update ON public.opportunity_applications
  FOR UPDATE USING (
    public.is_platform_or_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.opportunities o
      WHERE o.id = opportunity_applications.opportunity_id
        AND o.partner_id = auth.uid()
    )
  );

-- ------------------------------------------------------------------------------
-- 5. Private Storage Bucket for Student Resumes
-- ------------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'student-resumes',
  'student-resumes',
  false,
  5242880,
  ARRAY['application/pdf']
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 5242880,
  allowed_mime_types = ARRAY['application/pdf'];

DROP POLICY IF EXISTS student_resumes_insert_own ON storage.objects;
CREATE POLICY student_resumes_insert_own ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'student-resumes'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS student_resumes_select_own ON storage.objects;
CREATE POLICY student_resumes_select_own ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'student-resumes'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS student_resumes_select_admin ON storage.objects;
CREATE POLICY student_resumes_select_admin ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'student-resumes'
    AND public.is_platform_or_super_admin()
  );

DROP POLICY IF EXISTS student_resumes_select_partner ON storage.objects;
CREATE POLICY student_resumes_select_partner ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'student-resumes'
    AND EXISTS (
      SELECT 1
      FROM public.opportunity_applications oa
      JOIN public.opportunities o ON o.id = oa.opportunity_id
      WHERE oa.resume_storage_path = storage.objects.name
        AND o.partner_id = auth.uid()
    )
  );
