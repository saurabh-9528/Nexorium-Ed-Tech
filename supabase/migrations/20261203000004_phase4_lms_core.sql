-- ==============================================================================
-- Nexorium Ed Tech — Phase 4: Core LMS (Courses, Enrollments & Assessments)
-- Migration: 20261203000004_phase4_lms_core.sql
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. LMS Tables
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.courses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  title text NOT NULL,
  slug text NOT NULL UNIQUE,
  subtitle text,
  description text NOT NULL,
  level text NOT NULL DEFAULT 'beginner' CHECK (
    level IN ('beginner', 'intermediate', 'advanced')
  ),
  price_paise integer NOT NULL DEFAULT 0 CHECK (price_paise >= 0),
  requires_verified_student boolean NOT NULL DEFAULT true,
  status text NOT NULL DEFAULT 'draft' CHECK (
    status IN ('draft', 'published', 'archived')
  ),
  instructor_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_courses_status_level ON public.courses(status, level);
CREATE INDEX IF NOT EXISTS idx_courses_instructor_id ON public.courses(instructor_id);

DROP TRIGGER IF EXISTS trg_courses_updated_at ON public.courses;
CREATE TRIGGER trg_courses_updated_at
  BEFORE UPDATE ON public.courses
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.course_modules (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  title text NOT NULL,
  sort_order integer NOT NULL DEFAULT 1 CHECK (sort_order >= 1),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_course_modules_course_order
  ON public.course_modules(course_id, sort_order);

CREATE TABLE IF NOT EXISTS public.lessons (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  module_id uuid NOT NULL REFERENCES public.course_modules(id) ON DELETE CASCADE,
  title text NOT NULL,
  content_type text NOT NULL CHECK (
    content_type IN ('video', 'article', 'resource')
  ),
  markdown_content text,
  mux_playback_id text,
  is_free_preview boolean NOT NULL DEFAULT false,
  duration_seconds integer NOT NULL DEFAULT 0 CHECK (duration_seconds >= 0),
  sort_order integer NOT NULL DEFAULT 1 CHECK (sort_order >= 1),
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_lessons_module_order
  ON public.lessons(module_id, sort_order);

CREATE TABLE IF NOT EXISTS public.enrollments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  status text NOT NULL DEFAULT 'active' CHECK (
    status IN ('active', 'completed', 'revoked')
  ),
  progress_percent integer NOT NULL DEFAULT 0 CHECK (
    progress_percent BETWEEN 0 AND 100
  ),
  enrolled_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  CONSTRAINT uq_enrollments_student_course UNIQUE (student_id, course_id)
);

CREATE INDEX IF NOT EXISTS idx_enrollments_student_id ON public.enrollments(student_id);
CREATE INDEX IF NOT EXISTS idx_enrollments_course_id ON public.enrollments(course_id);

CREATE TABLE IF NOT EXISTS public.lesson_progress (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  enrollment_id uuid NOT NULL REFERENCES public.enrollments(id) ON DELETE CASCADE,
  lesson_id uuid NOT NULL REFERENCES public.lessons(id) ON DELETE CASCADE,
  is_completed boolean NOT NULL DEFAULT false,
  completed_at timestamptz,
  CONSTRAINT uq_lesson_progress_enrollment_lesson UNIQUE (enrollment_id, lesson_id)
);

CREATE INDEX IF NOT EXISTS idx_lesson_progress_enrollment_id
  ON public.lesson_progress(enrollment_id);

CREATE TABLE IF NOT EXISTS public.assignments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  course_id uuid NOT NULL REFERENCES public.courses(id) ON DELETE CASCADE,
  module_id uuid REFERENCES public.course_modules(id) ON DELETE SET NULL,
  title text NOT NULL,
  instructions text NOT NULL,
  due_at timestamptz,
  max_score integer NOT NULL DEFAULT 100 CHECK (max_score > 0),
  allow_file_upload boolean NOT NULL DEFAULT true,
  created_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE RESTRICT,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_assignments_course_id ON public.assignments(course_id);

DROP TRIGGER IF EXISTS trg_assignments_updated_at ON public.assignments;
CREATE TRIGGER trg_assignments_updated_at
  BEFORE UPDATE ON public.assignments
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.submissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  assignment_id uuid NOT NULL REFERENCES public.assignments(id) ON DELETE CASCADE,
  student_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  submission_text text,
  file_storage_path text,
  status text NOT NULL DEFAULT 'submitted' CHECK (
    status IN ('submitted', 'graded', 'resubmission_requested')
  ),
  score integer CHECK (score IS NULL OR score >= 0),
  feedback text,
  graded_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  submitted_at timestamptz NOT NULL DEFAULT now(),
  graded_at timestamptz,
  CONSTRAINT uq_submissions_assignment_student UNIQUE (assignment_id, student_id)
);

CREATE INDEX IF NOT EXISTS idx_submissions_assignment_status
  ON public.submissions(assignment_id, status);
CREATE INDEX IF NOT EXISTS idx_submissions_student_id
  ON public.submissions(student_id);

-- ------------------------------------------------------------------------------
-- 2. Submission Integrity & Grading Protection Triggers
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.protect_submission_grading_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_instructor_id uuid;
  v_max_score integer;
BEGIN
  SELECT c.instructor_id, a.max_score
  INTO v_instructor_id, v_max_score
  FROM public.assignments a
  JOIN public.courses c ON c.id = a.course_id
  WHERE a.id = NEW.assignment_id;

  IF NEW.score IS NOT NULL AND (NEW.score < 0 OR NEW.score > v_max_score) THEN
    RAISE EXCEPTION 'Submission score must be between 0 and assignment max_score (%).', v_max_score;
  END IF;

  IF auth.uid() IS NOT NULL
     AND NOT public.is_platform_or_super_admin()
     AND auth.uid() IS DISTINCT FROM v_instructor_id
     AND NOT public.has_role('mentor') THEN
    IF NEW.score IS DISTINCT FROM OLD.score
       OR NEW.feedback IS DISTINCT FROM OLD.feedback
       OR NEW.graded_by IS DISTINCT FROM OLD.graded_by
       OR NEW.graded_at IS DISTINCT FROM OLD.graded_at
       OR (NEW.status IS DISTINCT FROM OLD.status AND NEW.status = 'graded') THEN
      RAISE EXCEPTION 'Students cannot self-modify grading fields.';
    END IF;
  END IF;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_submission_grading ON public.submissions;
CREATE TRIGGER trg_protect_submission_grading
  BEFORE INSERT OR UPDATE ON public.submissions
  FOR EACH ROW EXECUTE FUNCTION public.protect_submission_grading_fields();

-- ------------------------------------------------------------------------------
-- 3. Enable Row Level Security (RLS) on ALL 7 Phase 4 Tables
-- ------------------------------------------------------------------------------

ALTER TABLE public.courses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.course_modules ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lessons ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.enrollments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.lesson_progress ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.assignments ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.submissions ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- 4. Least-Privilege RLS Policies
-- ------------------------------------------------------------------------------

-- 4.1 courses
DROP POLICY IF EXISTS courses_select_visible ON public.courses;
CREATE POLICY courses_select_visible ON public.courses
  FOR SELECT USING (
    status = 'published'
    OR instructor_id = auth.uid()
    OR public.is_platform_or_super_admin()
  );

DROP POLICY IF EXISTS courses_instructor_manage ON public.courses;
CREATE POLICY courses_instructor_manage ON public.courses
  FOR ALL USING (
    (public.has_role('instructor') AND instructor_id = auth.uid())
    OR public.is_platform_or_super_admin()
  )
  WITH CHECK (
    (public.has_role('instructor') AND instructor_id = auth.uid())
    OR public.is_platform_or_super_admin()
  );

-- 4.2 course_modules
DROP POLICY IF EXISTS course_modules_select_visible ON public.course_modules;
CREATE POLICY course_modules_select_visible ON public.course_modules
  FOR SELECT USING (
    EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = course_modules.course_id
        AND (c.status = 'published' OR c.instructor_id = auth.uid() OR public.is_platform_or_super_admin())
    )
  );

DROP POLICY IF EXISTS course_modules_manage ON public.course_modules;
CREATE POLICY course_modules_manage ON public.course_modules
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = course_modules.course_id
        AND ((public.has_role('instructor') AND c.instructor_id = auth.uid()) OR public.is_platform_or_super_admin())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = course_modules.course_id
        AND ((public.has_role('instructor') AND c.instructor_id = auth.uid()) OR public.is_platform_or_super_admin())
    )
  );

-- 4.3 lessons
DROP POLICY IF EXISTS lessons_select_visible ON public.lessons;
CREATE POLICY lessons_select_visible ON public.lessons
  FOR SELECT USING (
    EXISTS (
      SELECT 1
      FROM public.course_modules cm
      JOIN public.courses c ON c.id = cm.course_id
      WHERE cm.id = lessons.module_id
        AND (c.status = 'published' OR c.instructor_id = auth.uid() OR public.is_platform_or_super_admin())
    )
  );

DROP POLICY IF EXISTS lessons_manage ON public.lessons;
CREATE POLICY lessons_manage ON public.lessons
  FOR ALL USING (
    EXISTS (
      SELECT 1
      FROM public.course_modules cm
      JOIN public.courses c ON c.id = cm.course_id
      WHERE cm.id = lessons.module_id
        AND ((public.has_role('instructor') AND c.instructor_id = auth.uid()) OR public.is_platform_or_super_admin())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1
      FROM public.course_modules cm
      JOIN public.courses c ON c.id = cm.course_id
      WHERE cm.id = lessons.module_id
        AND ((public.has_role('instructor') AND c.instructor_id = auth.uid()) OR public.is_platform_or_super_admin())
    )
  );

-- 4.4 enrollments
DROP POLICY IF EXISTS enrollments_select_own_or_instructor ON public.enrollments;
CREATE POLICY enrollments_select_own_or_instructor ON public.enrollments
  FOR SELECT USING (
    student_id = auth.uid()
    OR public.is_platform_or_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = enrollments.course_id AND c.instructor_id = auth.uid()
    )
  );

DROP POLICY IF EXISTS enrollments_insert_own_free ON public.enrollments;
CREATE POLICY enrollments_insert_own_free ON public.enrollments
  FOR INSERT WITH CHECK (
    student_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = enrollments.course_id
        AND c.status = 'published'
        AND c.price_paise = 0
    )
  );

DROP POLICY IF EXISTS enrollments_admin_all ON public.enrollments;
CREATE POLICY enrollments_admin_all ON public.enrollments
  FOR ALL USING (public.is_platform_or_super_admin())
  WITH CHECK (public.is_platform_or_super_admin());

-- 4.5 lesson_progress
DROP POLICY IF EXISTS lesson_progress_own ON public.lesson_progress;
CREATE POLICY lesson_progress_own ON public.lesson_progress
  FOR ALL USING (
    EXISTS (
      SELECT 1 FROM public.enrollments e
      WHERE e.id = lesson_progress.enrollment_id
        AND (e.student_id = auth.uid() OR public.is_platform_or_super_admin())
    )
  )
  WITH CHECK (
    EXISTS (
      SELECT 1 FROM public.enrollments e
      WHERE e.id = lesson_progress.enrollment_id
        AND (e.student_id = auth.uid() OR public.is_platform_or_super_admin())
    )
  );

-- 4.6 assignments
DROP POLICY IF EXISTS assignments_select_enrolled_or_staff ON public.assignments;
CREATE POLICY assignments_select_enrolled_or_staff ON public.assignments
  FOR SELECT USING (
    public.is_platform_or_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = assignments.course_id AND c.instructor_id = auth.uid()
    )
    OR EXISTS (
      SELECT 1 FROM public.enrollments e
      WHERE e.course_id = assignments.course_id
        AND e.student_id = auth.uid()
        AND e.status IN ('active', 'completed')
    )
  );

DROP POLICY IF EXISTS assignments_manage_instructor ON public.assignments;
CREATE POLICY assignments_manage_instructor ON public.assignments
  FOR ALL USING (
    public.is_platform_or_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = assignments.course_id
        AND public.has_role('instructor')
        AND c.instructor_id = auth.uid()
    )
  )
  WITH CHECK (
    public.is_platform_or_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = assignments.course_id
        AND public.has_role('instructor')
        AND c.instructor_id = auth.uid()
    )
  );

-- 4.7 submissions
DROP POLICY IF EXISTS submissions_student_own ON public.submissions;
CREATE POLICY submissions_student_own ON public.submissions
  FOR SELECT USING (student_id = auth.uid());

DROP POLICY IF EXISTS submissions_student_insert ON public.submissions;
CREATE POLICY submissions_student_insert ON public.submissions
  FOR INSERT WITH CHECK (
    student_id = auth.uid()
    AND status = 'submitted'
    AND score IS NULL
    AND graded_by IS NULL
    AND EXISTS (
      SELECT 1
      FROM public.assignments a
      JOIN public.enrollments e ON e.course_id = a.course_id
      WHERE a.id = submissions.assignment_id
        AND e.student_id = auth.uid()
        AND e.status IN ('active', 'completed')
    )
  );

DROP POLICY IF EXISTS submissions_student_update ON public.submissions;
CREATE POLICY submissions_student_update ON public.submissions
  FOR UPDATE USING (student_id = auth.uid())
  WITH CHECK (student_id = auth.uid());

DROP POLICY IF EXISTS submissions_instructor_grade ON public.submissions;
CREATE POLICY submissions_instructor_grade ON public.submissions
  FOR ALL USING (
    public.is_platform_or_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.assignments a
      JOIN public.courses c ON c.id = a.course_id
      WHERE a.id = submissions.assignment_id
        AND c.instructor_id = auth.uid()
    )
  )
  WITH CHECK (
    public.is_platform_or_super_admin()
    OR EXISTS (
      SELECT 1
      FROM public.assignments a
      JOIN public.courses c ON c.id = a.course_id
      WHERE a.id = submissions.assignment_id
        AND c.instructor_id = auth.uid()
    )
  );

-- ------------------------------------------------------------------------------
-- 5. Private Storage Bucket for Assignment Submissions
-- ------------------------------------------------------------------------------

INSERT INTO storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
VALUES (
  'assignment-submissions',
  'assignment-submissions',
  false,
  10485760,
  ARRAY[
    'application/pdf',
    'application/zip',
    'application/x-zip-compressed',
    'image/png',
    'image/jpeg',
    'text/plain',
    'application/json',
    'text/markdown'
  ]
)
ON CONFLICT (id) DO UPDATE SET
  public = false,
  file_size_limit = 10485760,
  allowed_mime_types = ARRAY[
    'application/pdf',
    'application/zip',
    'application/x-zip-compressed',
    'image/png',
    'image/jpeg',
    'text/plain',
    'application/json',
    'text/markdown'
  ];

DROP POLICY IF EXISTS assignment_subs_insert_own ON storage.objects;
CREATE POLICY assignment_subs_insert_own ON storage.objects
  FOR INSERT TO authenticated
  WITH CHECK (
    bucket_id = 'assignment-submissions'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS assignment_subs_select_own ON storage.objects;
CREATE POLICY assignment_subs_select_own ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'assignment-submissions'
    AND (storage.foldername(name))[1] = auth.uid()::text
  );

DROP POLICY IF EXISTS assignment_subs_select_admin ON storage.objects;
CREATE POLICY assignment_subs_select_admin ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'assignment-submissions'
    AND public.is_platform_or_super_admin()
  );

DROP POLICY IF EXISTS assignment_subs_select_instructor ON storage.objects;
CREATE POLICY assignment_subs_select_instructor ON storage.objects
  FOR SELECT TO authenticated
  USING (
    bucket_id = 'assignment-submissions'
    AND EXISTS (
      SELECT 1
      FROM public.submissions s
      JOIN public.assignments a ON a.id = s.assignment_id
      JOIN public.courses c ON c.id = a.course_id
      WHERE s.file_storage_path = storage.objects.name
        AND c.instructor_id = auth.uid()
    )
  );
