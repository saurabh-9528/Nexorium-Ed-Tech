-- ==============================================================================
-- Nexorium Ed Tech — Phase 1 Database Foundation & Row Level Security (RLS)
-- Migration: 20261203000001_phase1_core_rls.sql
-- ==============================================================================

CREATE EXTENSION IF NOT EXISTS citext;

-- ------------------------------------------------------------------------------
-- 1. Shared Timestamp Trigger
-- ------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at = now();
  RETURN NEW;
END;
$$;

-- ------------------------------------------------------------------------------
-- 2. Core Tables
-- ------------------------------------------------------------------------------

-- 2.1 profiles (1:1 with auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  email citext NOT NULL UNIQUE,
  full_name text NOT NULL,
  phone varchar(20),
  avatar_path text,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_profiles_email ON public.profiles(email);
CREATE INDEX IF NOT EXISTS idx_profiles_is_active ON public.profiles(is_active);

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2.2 colleges (Pan-India Canonical Directory)
CREATE TABLE IF NOT EXISTS public.colleges (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  normalized_name text NOT NULL,
  aishe_code varchar(32) UNIQUE,
  university_name text NOT NULL,
  state text NOT NULL,
  district text NOT NULL,
  city text,
  is_partner boolean NOT NULL DEFAULT false,
  allowed_email_domains text[] NOT NULL DEFAULT '{}',
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_colleges_state_district ON public.colleges(state, district);
CREATE INDEX IF NOT EXISTS idx_colleges_normalized_name ON public.colleges(normalized_name);
CREATE INDEX IF NOT EXISTS idx_colleges_is_partner ON public.colleges(is_partner);

DROP TRIGGER IF EXISTS trg_colleges_updated_at ON public.colleges;
CREATE TRIGGER trg_colleges_updated_at
  BEFORE UPDATE ON public.colleges
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2.3 user_roles (Authoritative Server-Side RBAC)
CREATE TABLE IF NOT EXISTS public.user_roles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (
    role IN (
      'super_admin',
      'platform_admin',
      'college_admin',
      'instructor',
      'mentor',
      'student',
      'partner'
    )
  ),
  college_id uuid REFERENCES public.colleges(id) ON DELETE RESTRICT,
  assigned_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_user_roles_user_role_college UNIQUE (user_id, role, college_id),
  CONSTRAINT chk_college_admin_requires_college CHECK (
    (role = 'college_admin' AND college_id IS NOT NULL)
    OR (role <> 'college_admin')
  )
);

CREATE INDEX IF NOT EXISTS idx_user_roles_user_id ON public.user_roles(user_id);
CREATE INDEX IF NOT EXISTS idx_user_roles_college_id ON public.user_roles(college_id);

DROP TRIGGER IF EXISTS trg_user_roles_updated_at ON public.user_roles;
CREATE TRIGGER trg_user_roles_updated_at
  BEFORE UPDATE ON public.user_roles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2.4 audit_logs (Append-Only Immutable Security Trail)
CREATE TABLE IF NOT EXISTS public.audit_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  actor_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  actor_role text NOT NULL,
  action text NOT NULL,
  target_type text NOT NULL,
  target_id uuid,
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  ip_address inet,
  user_agent text,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_audit_logs_actor_id ON public.audit_logs(actor_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_target ON public.audit_logs(target_type, target_id);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created_at ON public.audit_logs(created_at DESC);

CREATE OR REPLACE FUNCTION public.prevent_audit_log_mutation()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only and cannot be modified or deleted.';
END;
$$;

DROP TRIGGER IF EXISTS trg_audit_logs_immutable ON public.audit_logs;
CREATE TRIGGER trg_audit_logs_immutable
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_audit_log_mutation();

-- 2.5 college_addition_requests (Path C: Unlisted College Onboarding)
CREATE TABLE IF NOT EXISTS public.college_addition_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  requested_by uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  proposed_name text NOT NULL,
  university_name text NOT NULL,
  state text NOT NULL,
  district text NOT NULL,
  website_url text,
  aishe_code varchar(32),
  status text NOT NULL DEFAULT 'pending' CHECK (
    status IN ('pending', 'approved', 'rejected', 'merged')
  ),
  resolved_college_id uuid REFERENCES public.colleges(id) ON DELETE SET NULL,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  rejection_reason text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_college_req_rejection_reason CHECK (
    (status = 'rejected' AND rejection_reason IS NOT NULL)
    OR (status <> 'rejected')
  )
);

CREATE INDEX IF NOT EXISTS idx_college_requests_status ON public.college_addition_requests(status);
CREATE INDEX IF NOT EXISTS idx_college_requests_requested_by ON public.college_addition_requests(requested_by);

DROP TRIGGER IF EXISTS trg_college_requests_updated_at ON public.college_addition_requests;
CREATE TRIGGER trg_college_requests_updated_at
  BEFORE UPDATE ON public.college_addition_requests
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2.6 student_profiles (Academic Profile & Anti-Spoofing Verification)
CREATE TABLE IF NOT EXISTS public.student_profiles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES public.profiles(id) ON DELETE CASCADE,
  college_id uuid REFERENCES public.colleges(id) ON DELETE RESTRICT,
  college_addition_request_id uuid REFERENCES public.college_addition_requests(id) ON DELETE SET NULL,
  registration_category text NOT NULL CHECK (
    registration_category IN ('partner_college', 'non_partner_college', 'unlisted_college')
  ),
  state text NOT NULL,
  district text NOT NULL,
  university_name text NOT NULL,
  college_name_snapshot text NOT NULL,
  degree text NOT NULL,
  course text NOT NULL,
  department text NOT NULL,
  academic_year smallint NOT NULL CHECK (academic_year BETWEEN 1 AND 6),
  semester smallint NOT NULL CHECK (semester BETWEEN 1 AND 12),
  roll_number varchar(64) NOT NULL,
  institutional_email citext,
  id_proof_storage_path text,
  verification_status text NOT NULL DEFAULT 'unverified' CHECK (
    verification_status IN ('unverified', 'pending_review', 'verified', 'rejected')
  ),
  verification_method text CHECK (
    verification_method IN ('domain_email', 'whitelist_match', 'document_review')
  ),
  verified_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  verified_at timestamptz,
  rejection_reason text,
  resubmission_count integer NOT NULL DEFAULT 0 CHECK (
    resubmission_count >= 0 AND resubmission_count <= 3
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT chk_student_rejection_reason CHECK (
    (verification_status = 'rejected' AND rejection_reason IS NOT NULL)
    OR (verification_status <> 'rejected')
  )
);

CREATE INDEX IF NOT EXISTS idx_student_profiles_college_id ON public.student_profiles(college_id);
CREATE INDEX IF NOT EXISTS idx_student_profiles_verification_status ON public.student_profiles(verification_status);
CREATE INDEX IF NOT EXISTS idx_student_profiles_college_roll ON public.student_profiles(college_id, roll_number);

DROP TRIGGER IF EXISTS trg_student_profiles_updated_at ON public.student_profiles;
CREATE TRIGGER trg_student_profiles_updated_at
  BEFORE UPDATE ON public.student_profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- 2.7 college_approved_students (Partner College Whitelist)
CREATE TABLE IF NOT EXISTS public.college_approved_students (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  college_id uuid NOT NULL REFERENCES public.colleges(id) ON DELETE CASCADE,
  roll_number varchar(64) NOT NULL,
  institutional_email citext,
  full_name text NOT NULL,
  degree text NOT NULL,
  graduation_year smallint NOT NULL,
  is_claimed boolean NOT NULL DEFAULT false,
  claimed_by_user_id uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_approved_students_college_roll UNIQUE (college_id, roll_number)
);

CREATE INDEX IF NOT EXISTS idx_approved_students_email
  ON public.college_approved_students(college_id, institutional_email);

DROP TRIGGER IF EXISTS trg_college_approved_students_updated_at ON public.college_approved_students;
CREATE TRIGGER trg_college_approved_students_updated_at
  BEFORE UPDATE ON public.college_approved_students
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ------------------------------------------------------------------------------
-- 3. Security Helper Functions (SECURITY DEFINER)
-- ------------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION public.has_role(target_role text)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.user_id = auth.uid()
      AND ur.role = target_role
      AND p.is_active = true
  );
$$;

CREATE OR REPLACE FUNCTION public.is_platform_or_super_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1
    FROM public.user_roles ur
    JOIN public.profiles p ON p.id = ur.user_id
    WHERE ur.user_id = auth.uid()
      AND ur.role IN ('super_admin', 'platform_admin')
      AND p.is_active = true
  );
$$;

-- Returns college_id ONLY if user is an active college_admin for a PARTNER college.
CREATE OR REPLACE FUNCTION public.get_partner_college_admin_college_id()
RETURNS uuid
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT ur.college_id
  FROM public.user_roles ur
  JOIN public.profiles p ON p.id = ur.user_id
  JOIN public.colleges c ON c.id = ur.college_id
  WHERE ur.user_id = auth.uid()
    AND ur.role = 'college_admin'
    AND p.is_active = true
    AND c.is_partner = true
    AND c.is_active = true
  LIMIT 1;
$$;

-- Guard trigger preventing students from self-modifying verification columns.
CREATE OR REPLACE FUNCTION public.protect_student_verification_fields()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NOT NULL AND NOT public.is_platform_or_super_admin()
     AND public.get_partner_college_admin_college_id() IS DISTINCT FROM NEW.college_id THEN
    IF NEW.verification_status IS DISTINCT FROM OLD.verification_status
       OR NEW.verification_method IS DISTINCT FROM OLD.verification_method
       OR NEW.verified_by IS DISTINCT FROM OLD.verified_by
       OR NEW.verified_at IS DISTINCT FROM OLD.verified_at
       OR NEW.rejection_reason IS DISTINCT FROM OLD.rejection_reason
       OR NEW.resubmission_count IS DISTINCT FROM OLD.resubmission_count THEN
      RAISE EXCEPTION 'Students cannot directly modify verification state fields.';
    END IF;
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_protect_student_verification ON public.student_profiles;
CREATE TRIGGER trg_protect_student_verification
  BEFORE UPDATE ON public.student_profiles
  FOR EACH ROW EXECUTE FUNCTION public.protect_student_verification_fields();

-- ------------------------------------------------------------------------------
-- 4. Enable Row Level Security (RLS) on ALL Phase 1 Tables
-- ------------------------------------------------------------------------------

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.colleges ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_roles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.audit_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.college_addition_requests ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.student_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.college_approved_students ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- 5. Least-Privilege RLS Policies
-- ------------------------------------------------------------------------------

-- 5.1 profiles
DROP POLICY IF EXISTS profiles_select_own ON public.profiles;
CREATE POLICY profiles_select_own ON public.profiles
  FOR SELECT USING (id = auth.uid());

DROP POLICY IF EXISTS profiles_update_own ON public.profiles;
CREATE POLICY profiles_update_own ON public.profiles
  FOR UPDATE USING (id = auth.uid())
  WITH CHECK (id = auth.uid());

DROP POLICY IF EXISTS profiles_select_admin ON public.profiles;
CREATE POLICY profiles_select_admin ON public.profiles
  FOR SELECT USING (public.is_platform_or_super_admin());

DROP POLICY IF EXISTS profiles_select_college_admin ON public.profiles;
CREATE POLICY profiles_select_college_admin ON public.profiles
  FOR SELECT USING (
    EXISTS (
      SELECT 1
      FROM public.student_profiles sp
      WHERE sp.user_id = profiles.id
        AND sp.college_id = public.get_partner_college_admin_college_id()
    )
  );

-- 5.2 colleges
DROP POLICY IF EXISTS colleges_select_active ON public.colleges;
CREATE POLICY colleges_select_active ON public.colleges
  FOR SELECT USING (is_active = true OR public.is_platform_or_super_admin());

DROP POLICY IF EXISTS colleges_admin_all ON public.colleges;
CREATE POLICY colleges_admin_all ON public.colleges
  FOR ALL USING (public.is_platform_or_super_admin())
  WITH CHECK (public.is_platform_or_super_admin());

-- 5.3 user_roles
DROP POLICY IF EXISTS user_roles_select_own ON public.user_roles;
CREATE POLICY user_roles_select_own ON public.user_roles
  FOR SELECT USING (user_id = auth.uid());

DROP POLICY IF EXISTS user_roles_super_admin_all ON public.user_roles;
CREATE POLICY user_roles_super_admin_all ON public.user_roles
  FOR ALL USING (public.has_role('super_admin'))
  WITH CHECK (public.has_role('super_admin'));

DROP POLICY IF EXISTS user_roles_platform_admin_select ON public.user_roles;
CREATE POLICY user_roles_platform_admin_select ON public.user_roles
  FOR SELECT USING (
    public.has_role('platform_admin') AND role <> 'super_admin'
  );

-- 5.4 audit_logs (read-only for admins; writes happen via service_role)
DROP POLICY IF EXISTS audit_logs_select_admin ON public.audit_logs;
CREATE POLICY audit_logs_select_admin ON public.audit_logs
  FOR SELECT USING (public.is_platform_or_super_admin());

-- 5.5 college_addition_requests
DROP POLICY IF EXISTS college_requests_insert_own ON public.college_addition_requests;
CREATE POLICY college_requests_insert_own ON public.college_addition_requests
  FOR INSERT WITH CHECK (requested_by = auth.uid());

DROP POLICY IF EXISTS college_requests_select_own ON public.college_addition_requests;
CREATE POLICY college_requests_select_own ON public.college_addition_requests
  FOR SELECT USING (requested_by = auth.uid());

DROP POLICY IF EXISTS college_requests_admin_all ON public.college_addition_requests;
CREATE POLICY college_requests_admin_all ON public.college_addition_requests
  FOR ALL USING (public.is_platform_or_super_admin())
  WITH CHECK (public.is_platform_or_super_admin());

-- 5.6 student_profiles
DROP POLICY IF EXISTS student_profiles_select_own ON public.student_profiles;
CREATE POLICY student_profiles_select_own ON public.student_profiles
  FOR SELECT USING (user_id = auth.uid());

DROP POLICY IF EXISTS student_profiles_insert_own ON public.student_profiles;
CREATE POLICY student_profiles_insert_own ON public.student_profiles
  FOR INSERT WITH CHECK (
    user_id = auth.uid()
    AND verification_status IN ('unverified', 'pending_review')
    AND verified_by IS NULL
    AND verified_at IS NULL
  );

DROP POLICY IF EXISTS student_profiles_update_own ON public.student_profiles;
CREATE POLICY student_profiles_update_own ON public.student_profiles
  FOR UPDATE USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid());

DROP POLICY IF EXISTS student_profiles_college_admin_select ON public.student_profiles;
CREATE POLICY student_profiles_college_admin_select ON public.student_profiles
  FOR SELECT USING (
    college_id IS NOT NULL
    AND college_id = public.get_partner_college_admin_college_id()
  );

DROP POLICY IF EXISTS student_profiles_college_admin_update ON public.student_profiles;
CREATE POLICY student_profiles_college_admin_update ON public.student_profiles
  FOR UPDATE USING (
    college_id IS NOT NULL
    AND college_id = public.get_partner_college_admin_college_id()
  )
  WITH CHECK (
    college_id IS NOT NULL
    AND college_id = public.get_partner_college_admin_college_id()
  );

DROP POLICY IF EXISTS student_profiles_platform_admin_all ON public.student_profiles;
CREATE POLICY student_profiles_platform_admin_all ON public.student_profiles
  FOR ALL USING (public.is_platform_or_super_admin())
  WITH CHECK (public.is_platform_or_super_admin());

-- 5.7 college_approved_students
DROP POLICY IF EXISTS approved_students_college_admin_all ON public.college_approved_students;
CREATE POLICY approved_students_college_admin_all ON public.college_approved_students
  FOR ALL USING (college_id = public.get_partner_college_admin_college_id())
  WITH CHECK (college_id = public.get_partner_college_admin_college_id());

DROP POLICY IF EXISTS approved_students_platform_admin_all ON public.college_approved_students;
CREATE POLICY approved_students_platform_admin_all ON public.college_approved_students
  FOR ALL USING (public.is_platform_or_super_admin())
  WITH CHECK (public.is_platform_or_super_admin());
