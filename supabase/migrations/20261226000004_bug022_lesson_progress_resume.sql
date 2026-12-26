-- ==============================================================================
-- Nexorium Ed Tech — Phase 2 (P2-T05-F1 / BUG-022): Durable Resume Watching
-- Migration: 20261226000004_bug022_lesson_progress_resume.sql
--
-- Forward-only additive migration preserving all existing lesson_progress rows,
-- completion flags, completion timestamps, foreign keys, and RLS policies.
-- Never stores signed playback URLs or authorization tokens.
-- ==============================================================================

ALTER TABLE public.lesson_progress
  ADD COLUMN IF NOT EXISTS last_position_seconds numeric(10, 2) NOT NULL DEFAULT 0
    CHECK (last_position_seconds >= 0),
  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DROP TRIGGER IF EXISTS trg_lesson_progress_updated_at ON public.lesson_progress;
CREATE TRIGGER trg_lesson_progress_updated_at
  BEFORE UPDATE ON public.lesson_progress
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

COMMENT ON COLUMN public.lesson_progress.last_position_seconds IS
  'Latest student playback position in seconds (>= 0). Separate from is_completed; never auto-completes lessons.';
COMMENT ON COLUMN public.lesson_progress.updated_at IS
  'Last server timestamp when playback position or completion status was updated.';
