-- ==============================================================================
-- Nexorium Ed Tech — Phase 2 Auth Triggers & Account Status Sync
-- Migration: 20261203000002_phase2_auth_triggers.sql
-- ==============================================================================

-- 1. Evolve public.profiles with account_status and mobile
ALTER TABLE public.profiles
  ADD COLUMN IF NOT EXISTS mobile varchar(20),
  ADD COLUMN IF NOT EXISTS account_status text NOT NULL DEFAULT 'pending'
    CHECK (account_status IN ('pending', 'active', 'suspended'));

CREATE INDEX IF NOT EXISTS idx_profiles_account_status
  ON public.profiles(account_status);

-- Keep is_active synchronized with account_status
CREATE OR REPLACE FUNCTION public.sync_profile_is_active()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.is_active := (NEW.account_status <> 'suspended');
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_sync_is_active ON public.profiles;
CREATE TRIGGER trg_profiles_sync_is_active
  BEFORE INSERT OR UPDATE OF account_status ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.sync_profile_is_active();

-- Update RLS security helpers to enforce account_status <> 'suspended'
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
      AND p.account_status <> 'suspended'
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
      AND p.account_status <> 'suspended'
  );
$$;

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
    AND p.account_status <> 'suspended'
    AND c.is_partner = true
    AND c.is_active = true
  LIMIT 1;
$$;

-- 2. Trigger: Auto-create profile and default 'student' role on auth.users insert
CREATE OR REPLACE FUNCTION public.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_full_name text;
  v_mobile text;
  v_initial_status text;
BEGIN
  v_full_name := COALESCE(
    NULLIF(trim(NEW.raw_user_meta_data ->> 'full_name'), ''),
    split_part(COALESCE(NEW.email, 'user'), '@', 1)
  );
  v_mobile := NULLIF(trim(NEW.raw_user_meta_data ->> 'mobile'), '');
  v_initial_status := CASE
    WHEN NEW.email_confirmed_at IS NOT NULL THEN 'active'
    ELSE 'pending'
  END;

  INSERT INTO public.profiles (id, email, full_name, mobile, phone, account_status)
  VALUES (NEW.id, NEW.email, v_full_name, v_mobile, v_mobile, v_initial_status)
  ON CONFLICT (id) DO NOTHING;

  INSERT INTO public.user_roles (user_id, role, college_id)
  VALUES (NEW.id, 'student', NULL)
  ON CONFLICT DO NOTHING;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_auth_user();

-- 3. Trigger: Transition account_status from 'pending' -> 'active' on email confirmation
-- Never overwrites 'suspended'.
CREATE OR REPLACE FUNCTION public.handle_auth_user_email_confirmed()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.email_confirmed_at IS NOT NULL AND OLD.email_confirmed_at IS NULL THEN
    UPDATE public.profiles
    SET account_status = 'active'
    WHERE id = NEW.id
      AND account_status = 'pending';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_email_confirmed ON auth.users;
CREATE TRIGGER on_auth_user_email_confirmed
  AFTER UPDATE OF email_confirmed_at ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_auth_user_email_confirmed();
