-- ==============================================================================
-- Nexorium Ed Tech — Phase 7: Community, Notifications & Analytics
-- Migration: 20261203000007_phase7_community_notifications_analytics.sql
-- ==============================================================================

-- ------------------------------------------------------------------------------
-- 1. Tables
-- ------------------------------------------------------------------------------

CREATE TABLE IF NOT EXISTS public.community_posts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  course_id uuid REFERENCES public.courses(id) ON DELETE CASCADE,
  category text NOT NULL DEFAULT 'general' CHECK (
    category IN ('general', 'course_qa', 'career', 'project_showcase', 'announcement')
  ),
  title text NOT NULL,
  body text NOT NULL,
  is_pinned boolean NOT NULL DEFAULT false,
  is_locked boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (
    status IN ('active', 'hidden', 'deleted')
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_community_posts_course_status
  ON public.community_posts(course_id, status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_community_posts_category_status
  ON public.community_posts(category, status, created_at DESC);

DROP TRIGGER IF EXISTS trg_community_posts_updated_at ON public.community_posts;
CREATE TRIGGER trg_community_posts_updated_at
  BEFORE UPDATE ON public.community_posts
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

CREATE TABLE IF NOT EXISTS public.community_replies (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  post_id uuid NOT NULL REFERENCES public.community_posts(id) ON DELETE CASCADE,
  author_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  body text NOT NULL,
  is_accepted_answer boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (
    status IN ('active', 'hidden', 'deleted')
  ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_community_replies_post_status
  ON public.community_replies(post_id, status, created_at ASC);

DROP TRIGGER IF EXISTS trg_community_replies_updated_at ON public.community_replies;
CREATE TRIGGER trg_community_replies_updated_at
  BEFORE UPDATE ON public.community_replies
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- Note: Phase 1 did not create notifications; create with Phase 7 spec.
CREATE TABLE IF NOT EXISTS public.notifications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  recipient_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  type text NOT NULL CHECK (
    type IN ('verification', 'enrollment', 'assessment', 'payment', 'certificate', 'career', 'community', 'system')
  ),
  title text NOT NULL,
  message text NOT NULL,
  action_url text,
  is_read boolean NOT NULL DEFAULT false,
  read_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_notifications_recipient_unread
  ON public.notifications(recipient_id, is_read, created_at DESC);

-- ------------------------------------------------------------------------------
-- 2. Enable Row Level Security (RLS) on ALL 3 Phase 7 Tables
-- ------------------------------------------------------------------------------

ALTER TABLE public.community_posts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.community_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.notifications ENABLE ROW LEVEL SECURITY;

-- ------------------------------------------------------------------------------
-- 3. Least-Privilege RLS Policies
-- ------------------------------------------------------------------------------

-- 3.1 community_posts
DROP POLICY IF EXISTS community_posts_select_visible ON public.community_posts;
CREATE POLICY community_posts_select_visible ON public.community_posts
  FOR SELECT USING (
    (
      status = 'active'
      AND (
        course_id IS NULL
        OR public.is_platform_or_super_admin()
        OR EXISTS (
          SELECT 1 FROM public.courses c
          WHERE c.id = community_posts.course_id AND c.instructor_id = auth.uid()
        )
        OR EXISTS (
          SELECT 1 FROM public.enrollments e
          WHERE e.course_id = community_posts.course_id
            AND e.student_id = auth.uid()
            AND e.status IN ('active', 'completed')
        )
      )
    )
    OR author_id = auth.uid()
    OR public.is_platform_or_super_admin()
  );

DROP POLICY IF EXISTS community_posts_insert_own ON public.community_posts;
CREATE POLICY community_posts_insert_own ON public.community_posts
  FOR INSERT WITH CHECK (
    author_id = auth.uid()
    AND (
      course_id IS NULL
      OR public.is_platform_or_super_admin()
      OR EXISTS (
        SELECT 1 FROM public.courses c
        WHERE c.id = community_posts.course_id AND c.instructor_id = auth.uid()
      )
      OR EXISTS (
        SELECT 1 FROM public.enrollments e
        WHERE e.course_id = community_posts.course_id
          AND e.student_id = auth.uid()
          AND e.status IN ('active', 'completed')
      )
    )
  );

DROP POLICY IF EXISTS community_posts_update_own_or_mod ON public.community_posts;
CREATE POLICY community_posts_update_own_or_mod ON public.community_posts
  FOR UPDATE USING (
    author_id = auth.uid()
    OR public.is_platform_or_super_admin()
    OR EXISTS (
      SELECT 1 FROM public.courses c
      WHERE c.id = community_posts.course_id AND c.instructor_id = auth.uid()
    )
  );

-- 3.2 community_replies
DROP POLICY IF EXISTS community_replies_select_visible ON public.community_replies;
CREATE POLICY community_replies_select_visible ON public.community_replies
  FOR SELECT USING (
    (
      status = 'active'
      AND EXISTS (
        SELECT 1 FROM public.community_posts cp
        WHERE cp.id = community_replies.post_id
          AND cp.status = 'active'
      )
    )
    OR author_id = auth.uid()
    OR public.is_platform_or_super_admin()
  );

DROP POLICY IF EXISTS community_replies_insert_own ON public.community_replies;
CREATE POLICY community_replies_insert_own ON public.community_replies
  FOR INSERT WITH CHECK (
    author_id = auth.uid()
    AND EXISTS (
      SELECT 1 FROM public.community_posts cp
      WHERE cp.id = community_replies.post_id
        AND cp.status = 'active'
        AND cp.is_locked = false
    )
  );

DROP POLICY IF EXISTS community_replies_update_own_or_mod ON public.community_replies;
CREATE POLICY community_replies_update_own_or_mod ON public.community_replies
  FOR UPDATE USING (
    author_id = auth.uid()
    OR public.is_platform_or_super_admin()
  );

-- 3.3 notifications (recipients SELECT & mark read; no direct client INSERT/DELETE)
DROP POLICY IF EXISTS notifications_select_own ON public.notifications;
CREATE POLICY notifications_select_own ON public.notifications
  FOR SELECT USING (recipient_id = auth.uid());

DROP POLICY IF EXISTS notifications_update_read_own ON public.notifications;
CREATE POLICY notifications_update_read_own ON public.notifications
  FOR UPDATE USING (recipient_id = auth.uid())
  WITH CHECK (recipient_id = auth.uid());
