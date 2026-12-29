# Phase 02 - Defect Register

No **Critical**, **High**, **Medium**, or **Low** database or product defects were discovered in Phase 02.

| Issue ID | Severity | Type | Description | Disposition |
|---|---|---|---|---|
| `P2-INFO-01` | Informational | Test harness | On Windows, `pg_ctl start` inside PowerShell holds inherited stdout/stderr pipe handles open when piped or awaited with `Start-Process -Wait`. Launching `postgres.exe` directly via `Start-Process -PassThru` with `pg_isready` polling avoided the hang cleanly. | QA-script note only; no repo change required |
| `P2-ENV-01` | Informational | Scope boundary | Plain PostgreSQL 16.16 with `bug017-bootstrap.sql` validates schema, RPCs, concurrency, and constraints; live managed Supabase Auth/PostgREST/Storage JWT enforcement remains to be validated on staging. | Verify on staging Supabase |
