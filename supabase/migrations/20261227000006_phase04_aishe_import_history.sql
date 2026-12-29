-- ==============================================================================
-- Nexorium Ed Tech — Phase 04: Private AISHE Import History & Audit Schema
-- Migration: 20261227000006_phase04_aishe_import_history.sql
--
-- Forward-only migration creating an internal-only schema (`institution_import`)
-- for tracking AISHE import runs, row-level change logs (for safe rollback),
-- conflicts, and validation errors.
--
-- Strictly inaccessible to PUBLIC, anon, and authenticated roles.
-- Preserves all 19 existing migrations, public.colleges ACLs, and RLS policies.
-- ==============================================================================

BEGIN;

CREATE SCHEMA IF NOT EXISTS institution_import;

REVOKE ALL ON SCHEMA institution_import FROM PUBLIC;
REVOKE ALL ON SCHEMA institution_import FROM anon;
REVOKE ALL ON SCHEMA institution_import FROM authenticated;
GRANT USAGE ON SCHEMA institution_import TO service_role;

CREATE TABLE IF NOT EXISTS institution_import.import_runs (
  run_id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  dataset_checksum varchar(64) NOT NULL,
  dataset_source text NOT NULL,
  source_export_date date NOT NULL,
  import_mode text NOT NULL CHECK (import_mode IN ('dry_run', 'import', 'rollback')),
  started_at timestamptz NOT NULL DEFAULT now(),
  completed_at timestamptz,
  duration_ms integer,
  total_records integer NOT NULL DEFAULT 0 CHECK (total_records >= 0),
  eligible_records integer NOT NULL DEFAULT 0 CHECK (eligible_records >= 0),
  inserted_records integer NOT NULL DEFAULT 0 CHECK (inserted_records >= 0),
  updated_records integer NOT NULL DEFAULT 0 CHECK (updated_records >= 0),
  unchanged_records integer NOT NULL DEFAULT 0 CHECK (unchanged_records >= 0),
  protected_records integer NOT NULL DEFAULT 0 CHECK (protected_records >= 0),
  review_records integer NOT NULL DEFAULT 0 CHECK (review_records >= 0),
  rejected_records integer NOT NULL DEFAULT 0 CHECK (rejected_records >= 0),
  status text NOT NULL DEFAULT 'running' CHECK (
    status IN ('running', 'completed', 'failed', 'rolled_back')
  ),
  rollback_status text NOT NULL DEFAULT 'none' CHECK (
    rollback_status IN ('none', 'rolled_back', 'refused', 'partial')
  ),
  error_summary text
);

CREATE TABLE IF NOT EXISTS institution_import.import_changes (
  id bigserial PRIMARY KEY,
  run_id uuid NOT NULL REFERENCES institution_import.import_runs(run_id) ON DELETE CASCADE,
  college_id uuid NOT NULL,
  aishe_code varchar(32) NOT NULL,
  action text NOT NULL CHECK (action IN ('insert', 'update')),
  before_state jsonb,
  after_state jsonb NOT NULL,
  changed_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_import_changes_run_id
  ON institution_import.import_changes(run_id);
CREATE INDEX IF NOT EXISTS idx_import_changes_aishe_code
  ON institution_import.import_changes(aishe_code);

CREATE TABLE IF NOT EXISTS institution_import.import_conflicts (
  id bigserial PRIMARY KEY,
  run_id uuid NOT NULL REFERENCES institution_import.import_runs(run_id) ON DELETE CASCADE,
  aishe_code varchar(32),
  conflict_type text NOT NULL,
  details jsonb NOT NULL DEFAULT '{}'::jsonb,
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_import_conflicts_run_id
  ON institution_import.import_conflicts(run_id);

CREATE TABLE IF NOT EXISTS institution_import.import_errors (
  id bigserial PRIMARY KEY,
  run_id uuid NOT NULL REFERENCES institution_import.import_runs(run_id) ON DELETE CASCADE,
  source_row_number integer,
  aishe_code varchar(32),
  error_code text NOT NULL,
  error_message text NOT NULL,
  recorded_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_import_errors_run_id
  ON institution_import.import_errors(run_id);

-- Strict least-privilege: revoke from PUBLIC/anon/authenticated; allow service_role only.
REVOKE ALL ON ALL TABLES IN SCHEMA institution_import FROM PUBLIC, anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA institution_import FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA institution_import TO service_role;
GRANT USAGE, SELECT ON ALL SEQUENCES IN SCHEMA institution_import TO service_role;

ALTER DEFAULT PRIVILEGES IN SCHEMA institution_import
  REVOKE ALL ON TABLES FROM PUBLIC, anon, authenticated;
ALTER DEFAULT PRIVILEGES IN SCHEMA institution_import
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA institution_import
  GRANT USAGE, SELECT ON SEQUENCES TO service_role;

COMMIT;
